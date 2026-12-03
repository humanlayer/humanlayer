import { UiSchema, type View } from '@effect/ui'
import { MenuItem } from '@effect/ui-kit/Menu'
import { Html, HtmlFiles } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema } from 'effect'
import { Check, Github, LoaderCircle, Plus, Ticket, Upload } from 'lucide'

import type { LauncherV3TicketProvider } from '@/modules/launcher-v3/launcher-v3-form'

const MENU_LABEL_CLASS = 'font-mono text-[10px] font-normal uppercase tracking-wider text-muted-foreground'
const ATTACH_FILES_VALUE = 'attach-files'
const FILE_INPUT_ID = 'launcher-attachment-files'
const PROVIDER_OPTIONS: ReadonlyArray<{ value: LauncherV3TicketProvider; label: string }> = [
	{ value: 'linear', label: 'Linear' },
	{ value: 'github', label: 'GitHub' },
	{ value: 'jira', label: 'Jira' },
]

const TicketProvider = Schema.Literals(['linear', 'github', 'jira'])
const IntegrationState = Schema.Struct({
	status: Schema.Literals(['available', 'loading', 'unavailable', 'unsupported']),
	description: Schema.String,
	actionLabel: Schema.optional(Schema.String),
})
const ProviderMap = <S extends Schema.Top>(schema: S) => Schema.Struct({ linear: schema, github: schema, jira: schema })

export const LauncherAttachmentControlProps = Schema.Struct({
	ticket: Schema.NullOr(Schema.Struct({ provider: TicketProvider, ticketId: Schema.String, name: Schema.String })),
	integrations: ProviderMap(IntegrationState),
	providerShortcuts: ProviderMap(Schema.String),
	disabled: Schema.optional(Schema.Boolean),
})

export const LauncherAttachmentControlEvents = UiSchema.TaggedEnum({
	RequestedAddTicket: { provider: TicketProvider },
	RequestedConnectIntegration: { provider: TicketProvider },
	RequestedAddFiles: { files: Schema.Array(Schema.instanceOf(File)) },
})

const LauncherAttachmentControlMessage = UiSchema.TaggedEnum({
	PickedAddContextItem: { value: Schema.String },
	ChoseFiles: { files: Schema.Array(Schema.instanceOf(File)) },
})

const providerOf = (value: string) => PROVIDER_OPTIONS.find((provider) => provider.value === value)?.value

const AddContextMenuEvents = UiSchema.TaggedEnum({ Picked: { value: Schema.String } })
const AddContextMenuMessage = UiSchema.TaggedEnum({ PickedAddContextMenuItem: { value: Schema.String } })

// The trigger carries the menu's and the tooltip's parts, and a headless closure only reruns for its own owner: both owners sit under this one so a single closure sees both fresh.
const AddContextMenu = Html.component({
	name: 'LauncherAddContextMenu',
	props: Schema.Struct({ items: Schema.Array(MenuItem) }),
	model: Schema.Struct({}),
	message: AddContextMenuMessage,
	events: AddContextMenuEvents,
}).make({
	init: () => ({}),
	update: { PickedAddContextMenuItem: ($, { value }) => $.emit(AddContextMenuEvents.Picked({ value })) },
	parts: (p) =>
		p.child(Tooltip, {
			props: {},
			parts: (tooltip) =>
				p.child(DropdownMenu, {
					props: { items: p.props.items, align: 'start' },
					onEmit: {
						RequestedOpen: () => undefined,
						RequestedClose: () => undefined,
						Picked: ({ value }) => AddContextMenuMessage.PickedAddContextMenuItem({ value }),
					},
					parts: (menu) => ({ menu, tooltip }),
				}),
		}),
})

type ControlMessage = typeof LauncherAttachmentControlMessage.Type

// What picking an item of the menu asks for: shared by the control and the one that holds the ticket dialog.
const ItemPick = UiSchema.TaggedEnum({
	PickFiles: {},
	RequestTicket: { provider: TicketProvider },
	RequestConnect: { provider: TicketProvider },
	Ignore: {},
})

const itemPickOf = (props: typeof LauncherAttachmentControlProps.Type, value: string) => {
	if (value === ATTACH_FILES_VALUE) {
		return ItemPick.PickFiles()
	}
	const provider = providerOf(value)
	if (provider === undefined) {
		return ItemPick.Ignore()
	}
	return props.integrations[provider].status === 'unavailable'
		? ItemPick.RequestConnect({ provider })
		: ItemPick.RequestTicket({ provider })
}

const pickFiles = () =>
	HtmlFiles.pick(({ files }) => LauncherAttachmentControlMessage.ChoseFiles({ files }), { multiple: true })

// `dialog` is drawn last inside the section: the ticket dialog of `LauncherAttachmentControlWithDialog`, which React drew beside the control.
const attachmentControlView = (
	h: Html.H<ControlMessage>,
	props: typeof LauncherAttachmentControlProps.Type,
	dialog: View.Content<ControlMessage> | undefined,
) => {
	const { ticket, integrations, providerShortcuts, disabled } = props
	const isDisabled = disabled === true
	const items = [
		{ value: ATTACH_FILES_VALUE, label: 'Attach files' },
		...PROVIDER_OPTIONS.map((provider) => ({
			value: provider.value,
			label: provider.label,
			// Unsupported integrations have no action, so the item is disabled and its description says who can set it up.
			disabled:
				isDisabled ||
				integrations[provider.value].status === 'loading' ||
				integrations[provider.value].status === 'unsupported',
		})),
	]

	const providerIcon = (provider: LauncherV3TicketProvider) =>
		provider === 'github'
			? Icon(h, 'Github', Github, { class: 'size-3.5 shrink-0' })
			: Icon(h, 'Ticket', Ticket, { class: 'size-3.5 shrink-0' })

	const integrationIndicator = (provider: { value: LauncherV3TicketProvider; label: string }) => {
		const integration = integrations[provider.value]
		if (integration.status === 'loading') {
			return Icon(h, 'LoaderCircle', LoaderCircle, { class: 'size-3.5 animate-spin' }).attrs({
				'aria-label': `${provider.label} availability loading`,
				'aria-hidden': undefined,
			})
		}
		if (integration.status === 'unavailable') {
			return h.span
				.class('text-[10px] font-medium uppercase tracking-wider')
				.children(integration.actionLabel ?? 'Connect')
		}
		if (ticket?.provider === provider.value) {
			return Icon(h, 'Check', Check, { class: 'size-3.5 text-[var(--terminal-success)]' }).attrs({
				'aria-label': 'Attached',
				'aria-hidden': undefined,
			})
		}
		return null
	}

	return AddContextMenu(h, {
		props: { items },
		onEmit: { Picked: ({ value }) => LauncherAttachmentControlMessage.PickedAddContextItem({ value }) },
		view: ({ menu, tooltip }) => {
			const trigger = TooltipTrigger(
				tooltip,
				DropdownMenuTrigger(
					menu,
					Button(h, { variant: 'ghost', size: 'sm', class: 'h-7 px-2' })
						.attr('aria-label', 'Add context')
						.disabled(isDisabled),
					{ disabled: isDisabled },
				),
			).children(
				Icon(h, 'Plus', Plus, { class: 'size-3.5' }),
				TooltipContent(h, tooltip, {
					class: 'space-y-1.5 py-2',
					children: [
						h.p.class('font-medium').children('Add context'),
						...PROVIDER_OPTIONS.map((provider) =>
							h.p
								.key(provider.value)
								.class('flex items-center justify-between gap-3')
								.children(
									h.span.children(provider.label),
									// The popup is the trigger's child: the button's hover:[&_kbd]:text-accent must not reach these keys.
									KeyboardShortcut(h, {
										size: 'xs',
										class: 'text-muted-foreground!',
									}).children(providerShortcuts[provider.value]),
								),
						),
					],
				}),
			)
			return h.section
				.attr('aria-label', 'Attachments')
				.class('flex min-w-0 flex-wrap items-center gap-1')
				.children(
					h.input
						.attrs({
							id: FILE_INPUT_ID,
							type: 'file',
							multiple: '',
							'aria-label': 'Attach files',
						})
						.class('sr-only')
						.disabled(isDisabled)
						.value('')
						.on('change', ({ files }) => LauncherAttachmentControlMessage.ChoseFiles({ files })),
					DropdownMenuContent(h, menu, {
						class: 'w-72',
						ariaLabel: 'Add context',
						children: [
							DropdownMenuLabel(h, { class: MENU_LABEL_CLASS }).children('Files'),
							DropdownMenuItem(h, menu, {
								value: ATTACH_FILES_VALUE,
								class: 'focus:bg-accent/10 focus:text-foreground',
								children: [
									Icon(h, 'Upload', Upload, {
										class: 'size-3.5 text-[var(--terminal-accent)]',
									}),
									h.span
										.class('flex min-w-0 flex-col')
										.children(
											h.span.class('text-xs font-medium').children('Attach files'),
											h.span
												.class('text-[10px] text-muted-foreground')
												.children('Upload files and add them to the task'),
										),
								],
							}),
							DropdownMenuSeparator(h, menu),
							DropdownMenuLabel(h, { class: MENU_LABEL_CLASS }).children('Tickets'),
							...PROVIDER_OPTIONS.map((provider) =>
								DropdownMenuItem(h, menu, {
									value: provider.value,
									children: [
										providerIcon(provider.value),
										h.div
											.class('flex w-full min-w-0 items-center justify-between gap-3')
											.children(
												h.span
													.class('flex min-w-0 flex-col')
													.children(
														h.span.class('text-xs font-medium').children(provider.label),
														h.span
															.class('text-[10px] text-muted-foreground')
															.children(integrations[provider.value].description),
													),
												h.span
													.class('flex shrink-0 items-center gap-2')
													.children(
														integrationIndicator(provider),
														KeyboardShortcut(h, { size: 'xs' }).children(
															providerShortcuts[provider.value],
														),
													),
											),
									],
								}),
							),
						],
					}),
					trigger,
					dialog,
				)
		},
	})
}

// The tray control for adding file and ticket context. Unavailable integrations stay selectable: picking one asks to connect it instead of opening the ticket dialog.
export const LauncherAttachmentControl = Html.component({
	name: 'LauncherAttachmentControl',
	props: LauncherAttachmentControlProps,
	model: Schema.Struct({}),
	message: LauncherAttachmentControlMessage,
	events: LauncherAttachmentControlEvents,
}).make({
	init: () => ({}),
	update: {
		PickedAddContextItem: ($, { value }) => {
			return ItemPick.match(itemPickOf($.props, value), {
				PickFiles: () => $.run(pickFiles()),
				RequestConnect: ({ provider }) =>
					$.emit(LauncherAttachmentControlEvents.RequestedConnectIntegration({ provider })),
				RequestTicket: ({ provider }) =>
					$.emit(LauncherAttachmentControlEvents.RequestedAddTicket({ provider })),
				Ignore: () => $.model,
			})
		},
		ChoseFiles: ($, { files }) =>
			files.length > 0 ? $.emit(LauncherAttachmentControlEvents.RequestedAddFiles({ files })) : $.model,
	},
	view: (h) => attachmentControlView(h, h.props, undefined),
})

// The same control with a slot for the ticket dialog (`LauncherAttachmentControlWired`): a view draws one node, and a component that places a slot cannot be a root, so a root mounts the one above.
export const LauncherAttachmentControlWithDialog = Html.component({
	name: 'LauncherAttachmentControlWithDialog',
	props: LauncherAttachmentControlProps,
	model: Schema.Struct({}),
	message: LauncherAttachmentControlMessage,
	events: LauncherAttachmentControlEvents,
	slots: ['dialog'],
}).make({
	init: () => ({}),
	update: {
		PickedAddContextItem: ($, { value }) => {
			return ItemPick.match(itemPickOf($.props, value), {
				PickFiles: () => $.run(pickFiles()),
				RequestConnect: ({ provider }) =>
					$.emit(LauncherAttachmentControlEvents.RequestedConnectIntegration({ provider })),
				RequestTicket: ({ provider }) =>
					$.emit(LauncherAttachmentControlEvents.RequestedAddTicket({ provider })),
				Ignore: () => $.model,
			})
		},
		ChoseFiles: ($, { files }) =>
			files.length > 0 ? $.emit(LauncherAttachmentControlEvents.RequestedAddFiles({ files })) : $.model,
	},
	view: (h) => attachmentControlView(h, h.props, h.slots.dialog),
})
