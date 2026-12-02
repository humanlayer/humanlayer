import { type View, Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { CopyCommentText } from '@humanlayer/ui/components/comment-card.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Popover, PopoverContent, PopoverTrigger } from '@humanlayer/ui/components/popover.ui'
import type { SessionLabel } from '@humanlayer/ui/components/session-label-badge.ui'
import { SessionLabelBadge } from '@humanlayer/ui/components/session-label-badge.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'
import { Copy, Folder, FolderOpen, Monitor, SquareSplitHorizontal, SquareSplitVertical, SquareTerminal } from 'lucide'
import { toast } from 'sonner'

import { taskTicketStream } from '@/hooks/live-queries/useTaskTicket.ui'
import { FOCUSED_AREAS } from '@/hooks/stores/focus-areas'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { openInEditor } from '@/integrations/desktop/editor'
import { openExternal } from '@/lib/url-opener'
import { isDesktop } from '@/lib/utils'

type TaskTicket = Stream.Success<ReturnType<typeof taskTicketStream>>
type DiffStyle = ReturnType<typeof useSettingsStore.getState>['diffStyle']

export const SessionInfoBarProps = Schema.Struct({
	// What the bar reads of `useSessionDetail()`.
	taskId: Schema.NullOr(Schema.String),
	workingDirectory: Schema.String,
	labels: opaque<unknown>(),
	canManageSession: Schema.Boolean,
	canSendPrompt: Schema.Boolean,
	isColocated: Schema.Boolean,
})

export const SessionInfoBarEvents = UiSchema.TaggedEnum({
	// `useSessionUiStore((state) => state.toggleTaskTerminal)`: that store belongs to the session detail provider, so its owner acts.
	RequestedToggleTerminal: {},
})

const SessionInfoBarMessage = UiSchema.TaggedEnum({
	ChangedTicket: { ticket: opaque<TaskTicket>() },
	ChangedMainAreaFocused: { isMainAreaFocused: Schema.Boolean },
	ChangedDiffStyle: { diffStyle: opaque<DiffStyle>() },
	EnteredOpenInEditor: {},
	LeftOpenInEditor: {},
	ClickedCopyWorkingDirectory: {},
	ClickedOpenInEditor: {},
	ClickedToggleDiffStyle: {},
	ClickedToggleTerminal: {},
	ClickedTicket: { url: Schema.String },
})

const NotifyCopied = Command.make('app/session-info-bar/NotifyCopied', { args: {} }, () =>
	Effect.sync(() => {
		toast.success('Copied to clipboard')
	}).pipe(Effect.as(Component.noop)),
)

const errorMessageOf = (error: unknown) =>
	typeof error === 'string' ? error : error instanceof Error ? error.message : 'Unknown error'

const reportOpenInEditorFailure = (error: unknown) => {
	const errorMessage = errorMessageOf(error)
	if (errorMessage.includes('does not exist')) {
		toast.error('Directory not found', { description: 'The session working directory no longer exists' })
	} else if (errorMessage.includes('is not installed')) {
		toast.error('Editor not found', { description: errorMessage })
	} else {
		toast.error('Failed to open editor', { description: errorMessage })
	}
}

// `handleOpenInEditor`: the editor is read when the click happens, as the callback read it.
const OpenInEditor = Command.make(
	'app/session-info-bar/OpenInEditor',
	{ args: { workingDirectory: Schema.String } },
	({ workingDirectory }) => {
		const editor = useSettingsStore.getState().defaultEditor
		return Effect.tryPromise(() =>
			openInEditor({ path: workingDirectory, editor: editor === 'system' ? null : editor }),
		).pipe(
			Effect.match({
				onSuccess: () =>
					toast.success('Opened in editor', {
						description: `Opening ${workingDirectory} in ${editor === 'system' ? 'default application' : editor}`,
					}),
				onFailure: ({ cause }) => reportOpenInEditorFailure(cause),
			}),
			Effect.as(Component.noop),
		)
	},
)

const SetDiffStyle = Command.make(
	'app/session-info-bar/SetDiffStyle',
	{ args: { diffStyle: opaque<DiffStyle>() } },
	({ diffStyle }) =>
		Effect.sync(() => {
			useSettingsStore.getState().setDiffStyle(diffStyle)
		}).pipe(Effect.as(Component.noop)),
)

const OpenTicket = Command.make('app/session-info-bar/OpenTicket', { args: { url: Schema.String } }, ({ url }) =>
	Effect.sync(() => {
		void openExternal(url)
	}).pipe(Effect.as(Component.noop)),
)

// The info bar above the conversation stream on the desktop session detail page: working directory with
// copy/open-in-editor actions, diff-style and terminal toggles, session labels, and ticket badge.
// Draw it as `SessionInfoBar(h, { props: { taskId, workingDirectory, labels, canManageSession, canSendPrompt, isColocated }, onEmit: { RequestedToggleTerminal: () => ... } })`.
export const SessionInfoBar = Html.component({
	name: 'SessionInfoBar',
	props: SessionInfoBarProps,
	model: Schema.Struct({
		ticket: opaque<TaskTicket>(),
		// Lights up while the main (conversation) area owns keyboard focus.
		isMainAreaFocused: Schema.Boolean,
		isHoveringOpenInEditor: Schema.Boolean,
		diffStyle: opaque<DiffStyle>(),
	}),
	message: SessionInfoBarMessage,
	events: SessionInfoBarEvents,
}).make({
	init: () => ({
		ticket: undefined,
		isMainAreaFocused: useFocusStore.getState().focusedArea === FOCUSED_AREAS.MAIN,
		isHoveringOpenInEditor: false,
		diffStyle: useSettingsStore.getState().diffStyle,
	}),
	update: {
		ChangedTicket: ($, { ticket }) => $.evolve({ ticket }),
		ChangedMainAreaFocused: ($, { isMainAreaFocused }) => $.evolve({ isMainAreaFocused }),
		ChangedDiffStyle: ($, { diffStyle }) => $.evolve({ diffStyle }),
		EnteredOpenInEditor: ($) => $.evolve({ isHoveringOpenInEditor: true }),
		LeftOpenInEditor: ($) => $.evolve({ isHoveringOpenInEditor: false }),
		ClickedCopyWorkingDirectory: ($) =>
			$.props.workingDirectory
				? $.run(CopyCommentText.make({ text: $.props.workingDirectory })).run(NotifyCopied.make({}))
				: $.model,
		ClickedOpenInEditor: ($) =>
			$.props.workingDirectory
				? $.run(OpenInEditor.make({ workingDirectory: $.props.workingDirectory }))
				: $.model,
		ClickedToggleDiffStyle: ($) =>
			$.run(SetDiffStyle.make({ diffStyle: $.model.diffStyle === 'split' ? 'unified' : 'split' })),
		ClickedToggleTerminal: ($) =>
			$.props.isColocated ? $.emit(SessionInfoBarEvents.RequestedToggleTerminal()) : $.model,
		ClickedTicket: ($, { url }) => $.run(OpenTicket.make({ url })),
	},
	subscriptions: ({ props }) => [
		Subscription.make('ticket', [props.taskId], ([taskId]) =>
			taskTicketStream(taskId).pipe(Stream.map((ticket) => SessionInfoBarMessage.ChangedTicket({ ticket }))),
		),
		Subscription.make(
			'main-area-focused',
			zustandStream(useFocusStore, (state) => state.focusedArea === FOCUSED_AREAS.MAIN).pipe(
				Stream.map((isMainAreaFocused) => SessionInfoBarMessage.ChangedMainAreaFocused({ isMainAreaFocused })),
			),
		),
		Subscription.make(
			'diff-style',
			zustandStream(useSettingsStore, (state) => state.diffStyle).pipe(
				Stream.map((diffStyle) => SessionInfoBarMessage.ChangedDiffStyle({ diffStyle })),
			),
		),
	],
	view: (h, model) => {
		const { workingDirectory, labels, canManageSession, canSendPrompt, isColocated } = h.props
		const { ticket, isMainAreaFocused, isHoveringOpenInEditor, diffStyle } = model
		const canOpenInEditor = isDesktop() && isColocated

		const copyDirectoryButton = Tooltip(h, {
			key: 'working-directory',
			props: { side: 'bottom' },
			view: (tooltip) =>
				TooltipTrigger(
					tooltip,
					Button(h, {
						type: 'button',
						variant: 'ghost',
						class: 'h-auto min-w-0 flex-1 justify-start border-transparent p-0 text-sm normal-case tracking-normal text-foreground hover:bg-transparent hover:border-transparent hover:text-[var(--terminal-accent)]',
					})
						.on('click', SessionInfoBarMessage.ClickedCopyWorkingDirectory())
						.attr('aria-label', 'Copy working directory'),
				).children(
					h.span
						.class('block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap')
						.children(workingDirectory),
					TooltipContent(h, tooltip, {
						class: 'max-w-md break-all font-mono text-xs',
						children: [workingDirectory],
					}),
				),
		})

		const copyIconButton = Tooltip(h, {
			key: 'copy',
			props: { side: 'bottom' },
			view: (tooltip) =>
				TooltipTrigger(
					tooltip,
					Button(h, { variant: 'ghost', size: 'icon', class: 'h-5 w-5' })
						.on('click', SessionInfoBarMessage.ClickedCopyWorkingDirectory())
						.attr('aria-label', 'Copy working directory'),
				).children(
					Icon(h, 'Copy', Copy, { class: 'w-3 h-3' }),
					TooltipContent(h, tooltip, { children: [h.p.children('Copy working directory')] }),
				),
		})

		const openInEditorButton = Tooltip(h, {
			key: 'open-in-editor',
			props: { side: 'bottom' },
			view: (tooltip) =>
				TooltipSpanTrigger(
					tooltip,
					h.span
						.on('mouseenter', SessionInfoBarMessage.EnteredOpenInEditor())
						.on('mouseleave', SessionInfoBarMessage.LeftOpenInEditor()),
				).children(
					Button(h, { variant: 'ghost', size: 'icon', class: 'w-5 h-5' })
						.on('click', SessionInfoBarMessage.ClickedOpenInEditor())
						.disabled(!canOpenInEditor)
						.attr('aria-label', 'Open in editor')
						.children(
							isHoveringOpenInEditor
								? Icon(h, 'FolderOpen', FolderOpen, { class: 'w-3 h-3' })
								: Icon(h, 'Folder', Folder, { class: 'w-3 h-3' }),
						),
					TooltipContent(h, tooltip, {
						children: [
							canOpenInEditor
								? h.p
										.class('flex items-center gap-1')
										.children('Open in editor ', KeyboardShortcut(h).children('⌘+⇧+O'))
								: h.p.children('Open in editor is not available for sessions running on remote hosts'),
						],
					}),
				),
		})

		const diffToggleButton = Tooltip(h, {
			key: 'diff-style',
			props: { side: 'bottom' },
			view: (tooltip) =>
				TooltipTrigger(
					tooltip,
					Button(h, { variant: 'ghost', size: 'icon', class: 'w-5 h-5' })
						.on('click', SessionInfoBarMessage.ClickedToggleDiffStyle())
						.attr('aria-label', 'Toggle diff view'),
				).children(
					diffStyle === 'split'
						? Icon(h, 'SquareSplitVertical', SquareSplitVertical, { class: 'w-3 h-3' })
						: Icon(h, 'SquareSplitHorizontal', SquareSplitHorizontal, { class: 'w-3 h-3' }),
					TooltipContent(h, tooltip, {
						children: [
							h.p.children(
								diffStyle === 'split' ? 'Switch to inline diff view' : 'Switch to split diff view',
							),
						],
					}),
				),
		})

		// Terminal toggle: desktop apps only, session owners only.
		const terminalButton =
			isDesktop() && canManageSession
				? Tooltip(h, {
						key: 'terminal',
						props: { side: 'bottom' },
						view: (tooltip) =>
							TooltipSpanTrigger(tooltip, h.span).children(
								Button(h, { variant: 'ghost', size: 'icon', class: 'w-5 h-5' })
									.on('click', SessionInfoBarMessage.ClickedToggleTerminal())
									.disabled(!isColocated)
									.attr('aria-label', 'Open session terminal')
									.children(Icon(h, 'SquareTerminal', SquareTerminal, { class: 'w-3 h-3' })),
								TooltipContent(h, tooltip, {
									children: [
										isColocated
											? h.p
													.class('flex items-center gap-1')
													.children(
														'Open session terminal ',
														KeyboardShortcut(h).children('⌘+J'),
													)
											: h.p.children(
													'Terminal is not available for sessions running on remote hosts',
												),
									],
								}),
							),
					})
				: undefined

		// Session labels
		const labelBadges =
			Array.isArray(labels) && labels.length > 0
				? h.div.class('flex gap-1.5 items-center').children(
						// SAFETY: the sessions table types `labels` as SessionLabel[].
						(labels as SessionLabel[]).map((label) => SessionLabelBadge(h, { label })?.key(label.name)),
					)
				: undefined

		// Read-only badge for shared sessions
		const readOnlyBadge = canSendPrompt
			? undefined
			: Badge(h, { variant: 'outline', class: 'text-xs' }).children('READ-ONLY')

		// Ticket badge from deterministic task-level ticket_id
		const ticketBadge = ticket?.ticket_id
			? h.div.class('flex gap-1.5 items-center').children(
					ticket.ticket_url
						? Button(h, { variant: 'outline', size: 'sm', class: 'h-5 px-1.5 text-[10px] font-mono' })
								.on('click', SessionInfoBarMessage.ClickedTicket({ url: ticket.ticket_url }))
								.children(ticket.ticket_id)
						: Button(h, {
								variant: 'outline',
								size: 'sm',
								class: 'h-5 px-1.5 text-[10px] font-mono pointer-events-none',
							}).children(ticket.ticket_id),
				)
			: undefined

		return h.div
			.class(
				cn(
					'shrink-0 flex h-9 items-center justify-between px-2 text-xs text-muted-foreground',
					isMainAreaFocused && 'bg-accent/10',
				),
			)
			.children(
				h.div
					.class('flex min-w-0 flex-1 items-center gap-1')
					.children(
						h.div
							.class('inline-flex items-center gap-1 min-w-0 flex-1')
							.children(
								copyDirectoryButton,
								copyIconButton,
								openInEditorButton,
								diffToggleButton,
								terminalButton,
							),
						labelBadges,
						readOnlyBadge,
						ticketBadge,
					),
			)
	},
})

// `HostRenameControl`: the host's name as a button that opens a rename popover. The caller owns the open state and the
// draft (`renameOpen`, `renameValue`) and turns each action into its own message.
// The popup is a top-layer popover drawn before the trigger, so the popover encloses the trigger's parent: pass that parent
// as `parent` (with `h.span.class(...)`) and the siblings that follow the button as `after`.
//   HostRenameControl(h, { key, parent: h.span.class('inline-flex min-w-0 items-center gap-2'), after: [badge], hostDisplayName, renameOpen, renameValue,
//     onOpenRename: msg, onOpenChange: (open) => msg, onRenameValueChange: (value) => msg, onSaveRename: msg })
// It is `undefined` without a host name (React rendered null): draw `parent` yourself then.
export const HostRenameControl = <Msg, C extends View.Children<Msg>>(
	h: Html.H<Msg>,
	input: {
		readonly key: string
		readonly parent: ReturnType<Html.H<Msg>['span']['class']>
		readonly after: C
		readonly hostDisplayName?: string | null | undefined
		readonly renameOpen: boolean
		readonly renameValue: string
		readonly onOpenRename: Msg
		// Always called with `false`: Escape, an outside press, a press on the open trigger and the Cancel button. Opening is `onOpenRename`.
		readonly onOpenChange: (open: boolean) => Msg
		readonly onRenameValueChange: (value: string) => Msg
		readonly onSaveRename: Msg
		readonly class?: string | undefined
		// The `id` the trigger carries, for the popover to place itself against it (see Popover `triggerId`).
		readonly triggerId: string
	},
) => {
	if (!input.hostDisplayName) {
		return undefined
	}
	const { hostDisplayName } = input
	return Popover(h, {
		key: input.key,
		props: { open: input.renameOpen, align: 'end', sideOffset: 4, triggerId: input.triggerId },
		// The kit presses its trigger on pointer down, Radix on click: opening is `onOpenRename` (which sets `renameOpen` and seeds the draft), so a press on the open trigger closes and nothing reopens it.
		onEmit: { ChangedOpen: ({ open }) => (open ? input.onOpenRename : input.onOpenChange(false)) },
		view: (popover) =>
			input.parent.children(
				PopoverContent(h, popover, {
					class: 'w-64 p-3',
					children: [
						h.div.class('space-y-2').children(
							h.p.class('text-xs font-medium').children('Rename host'),
							Input(h, { class: 'h-7 text-xs' })
								.value(input.renameValue)
								.attr('placeholder', 'Display name...')
								.on('input', ({ value }) => input.onRenameValueChange(value))
								.on('keydown', ({ key }) => (key === 'Enter' ? input.onSaveRename : undefined), {
									preventDefault: true,
								}),
							h.div
								.class('flex justify-end gap-1')
								.children(
									Button(h, { variant: 'ghost', size: 'sm', class: 'h-6 text-xs' })
										.on('click', input.onOpenChange(false))
										.children('Cancel'),
									Button(h, { size: 'sm', class: 'h-6 text-xs' })
										.on('click', input.onSaveRename)
										.children('Save'),
								),
						),
					],
				}),
				PopoverTrigger(
					popover,
					h.button
						.attr('type', 'button')
						.attr('id', input.triggerId)
						.class(
							cn(
								'inline-flex h-5 min-w-0 items-center gap-1 text-sm hover:text-foreground transition-colors cursor-pointer',
								input.class,
							),
						),
				).children(
					h.span
						.class('inline-flex h-5 w-5 shrink-0 items-center justify-center')
						.children(Icon(h, 'Monitor', Monitor, { class: 'h-3 w-3 text-accent' })),
					h.span.class('min-w-0 truncate').children(hostDisplayName),
				),
				input.after,
			),
	})
}
