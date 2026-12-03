import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html, HtmlFiles } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Effect, Schema, Stream } from 'effect'
import { File as FileIcon, Gauge, Paperclip, Plus, Ticket, Users, X } from 'lucide'

import { useSettingsStore } from '@/hooks/stores/settingsStore'
import type { ConnectIntegrationOutcome } from '@/hooks/useConnectIntegrationAction'
import { connectIntegration } from '@/hooks/useConnectIntegrationAction.ui'
import { integrationNotSetUpMessage } from '@/lib/integration-capabilities'
import { formatTokens } from '@/minimalist/lib/format'
import {
	type IssueSourceState,
	issueSourceState,
	issueSourceStateStream,
	PROVIDER_NAMES,
	type TicketProvider,
} from '@/minimalist/lib/tickets.ui'
import type { Attachment } from '@/minimalist/lib/use-attachments.ui'

import { Menu, MenuItem, MenuLabel, MenuSeparator } from './Menu.ui'

const ISSUE_PROVIDERS = ['linear', 'github', 'jira'] as const

const IssueProvider = Schema.Literals(ISSUE_PROVIDERS)

const PickedFiles = Schema.Array(Schema.instanceOf(File))

/**
 * Chips for the files about to be sent: a thumbnail or file icon, upload state, and remove. Each click is the message
 * the caller gives: `onRetry(entry)` for a failed upload, `onRemove(id)`.
 */
export const AttachmentChips = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly files: ReadonlyArray<Attachment>
		readonly disabled: boolean
		readonly onRetry: (entry: Attachment) => Msg
		readonly onRemove: (id: string) => Msg
	},
) =>
	h.div
		.class('attachments')
		.attrs({ 'aria-live': 'polite' })
		.children(
			input.files.map((entry) =>
				h.div
					.key(entry.id)
					.class('attachment')
					.children(
						entry.preview
							? h.img.class('thumb').attrs({ src: entry.preview, alt: '' })
							: Icon(h, 'File', FileIcon, { class: 'i sm', strokeWidth: 1.6 }),
						h.span.attrs({ title: entry.file.name }).children(entry.file.name),
						entry.status === 'uploading' ? h.span.class('muted').children('Uploading…') : null,
						entry.status === 'failed'
							? h.button
									.attrs({ type: 'button' })
									.on('click', () => input.onRetry(entry))
									.children('Retry upload')
							: null,
						h.button
							.attrs({ type: 'button', 'aria-label': `Remove ${entry.file.name}` })
							.disabled(input.disabled)
							.on('click', () => input.onRemove(entry.id))
							.children(Icon(h, 'X', X, { class: 'i sm' })),
					),
			),
		)

// What the hook returned before its answer was in: connected, so the menu does not flicker. A tracker's answer, and
// whether this deployment has the keys, are in the settings store already.
const initialState = (provider: TicketProvider): IssueSourceState => {
	const state = useSettingsStore.getState()
	if (provider === 'github') {
		return issueSourceState({ configured: state.githubConfigured, connected: true })
	}
	return provider === 'linear'
		? issueSourceState({
				configured: state.linearConfigured,
				connected: state.linearEnabled && !state.linearNeedsReauth,
			})
		: issueSourceState({ configured: state.jiraConfigured, connected: state.jiraEnabled && !state.jiraNeedsReauth })
}

const IssueSourceStateSchema = Schema.Literals(['connected', 'disconnected', 'not-set-up'])

const IssueItemMessage = UiSchema.TaggedEnum({
	ChangedState: { state: IssueSourceStateSchema },
	ClickedItem: {},
})

const IssueItemEvents = UiSchema.TaggedEnum({ Picked: { provider: IssueProvider, connected: Schema.Boolean } })

/**
 * "Linear issue" when connected; otherwise "Connect Linear", which starts the install and then opens the dialog.
 * When this deployment has no Linear keys, a disabled "Linear issue" says who can set it up.
 * It only reports the pick: the menu closes with it, and the connect work is the caller's.
 */
const IssueItem = Html.component({
	name: 'IssueItem',
	props: Schema.Struct({ provider: IssueProvider }),
	model: Schema.Struct({ state: IssueSourceStateSchema }),
	message: IssueItemMessage,
	events: IssueItemEvents,
}).make({
	init: ({ props }) => ({ state: initialState(props.provider) }),
	update: {
		ChangedState: ($, { state }) => $.evolve({ state }),
		ClickedItem: ($) =>
			$.model.state === 'not-set-up'
				? $.model
				: $.emit(
						IssueItemEvents.Picked({
							provider: $.props.provider,
							connected: $.model.state === 'connected',
						}),
					),
	},
	subscriptions: ({ props }) => [
		Subscription.make('issue-source', [props.provider], ([provider]) =>
			issueSourceStateStream(provider).pipe(Stream.map((state) => IssueItemMessage.ChangedState({ state }))),
		),
	],
	view: (h, { state }) => {
		const name = PROVIDER_NAMES[h.props.provider]
		if (state === 'not-set-up') {
			return MenuItem(h, {
				icon: Icon(h, 'Ticket', Ticket, { class: 'i sm', strokeWidth: 1.6 }),
				label: `${name} issue`,
				detail: integrationNotSetUpMessage(name),
				disabled: true,
			})
		}
		const connected = state === 'connected'
		return MenuItem(h, {
			icon: Icon(h, 'Ticket', Ticket, { class: 'i sm', strokeWidth: 1.6 }),
			label: connected ? `${name} issue` : `Connect ${name}`,
			detail: connected ? undefined : `Start tasks from ${name} issues`,
			onSelect: IssueItemMessage.ClickedItem(),
		})
	},
})

export const AddButtonProps = Schema.Struct({
	// Whether the page takes files: the React prop was `attachments`.
	canAttach: Schema.Boolean,
	disabled: Schema.Boolean,
	// Whether the page takes an issue: the React prop was `onAddIssue`.
	canAddIssue: Schema.Boolean,
	multiplayer: Schema.optional(
		Schema.Struct({ active: Schema.Boolean, detail: Schema.String, disabled: Schema.Boolean }),
	),
})
export type AddButtonProps = typeof AddButtonProps.Type

export const AddButtonEvents = UiSchema.TaggedEnum({
	RequestedAddFiles: { files: PickedFiles },
	RequestedAddIssue: { provider: IssueProvider },
	RequestedMultiplayer: {},
})

export const AddButtonMessage = UiSchema.TaggedEnum({
	ClickedAdd: {},
	RequestedCloseMenu: {},
	PickedFilesItem: {},
	ChoseFiles: { files: PickedFiles },
	PickedIssueItem: { provider: IssueProvider, connected: Schema.Boolean },
	CompletedConnectIssueSource: {
		provider: IssueProvider,
		outcome: Schema.Literals(['already-connected', 'started', 'failed']),
	},
	PickedMultiplayerItem: {},
})

const pickFiles = () => HtmlFiles.pick(({ files }) => AddButtonMessage.ChoseFiles({ files }), { multiple: true })

const ConnectIssueSource = Command.make(
	'app/minimalist/ConnectIssueSource',
	{ args: { provider: IssueProvider } },
	({ provider }) =>
		connectIntegration(provider).pipe(
			Effect.map((outcome: ConnectIntegrationOutcome): typeof AddButtonMessage.Type =>
				AddButtonMessage.CompletedConnectIssueSource({ provider, outcome }),
			),
		),
)

const addButtonLabel = (props: AddButtonProps): string => {
	if (props.multiplayer) {
		return 'Open composer options'
	}
	return props.canAddIssue ? 'Add files or an issue' : 'Add files'
}

/**
 * The `+` button. It picks files, or, where the page takes an issue, opens a menu of files and the issue trackers.
 * The caller adds the files it hears with `RequestedAddFiles`. The file picker is the browser's, opened by a Command,
 * so the page keeps no hidden file input.
 */
export const AddButton = Html.component({
	name: 'MinimalistAddButton',
	props: AddButtonProps,
	model: Schema.Struct({ open: Schema.Boolean }),
	message: AddButtonMessage,
	events: AddButtonEvents,
}).make({
	init: () => ({ open: false }),
	update: {
		ClickedAdd: ($) => {
			const { canAddIssue, multiplayer } = $.props
			return canAddIssue || multiplayer !== undefined ? $.evolve({ open: true }) : $.run(pickFiles())
		},
		RequestedCloseMenu: ($) => $.evolve({ open: false }),
		PickedFilesItem: ($) => $.evolve({ open: false }).run(pickFiles()),
		ChoseFiles: ($, { files }) =>
			files.length > 0 ? $.emit(AddButtonEvents.RequestedAddFiles({ files })) : $.model,
		PickedIssueItem: ($, { provider, connected }) => {
			const closed = $.evolve({ open: false })
			return connected
				? closed.emit(AddButtonEvents.RequestedAddIssue({ provider }))
				: closed.run(ConnectIssueSource.make({ provider }))
		},
		CompletedConnectIssueSource: ($, { provider, outcome }) =>
			outcome === 'already-connected' ? $.emit(AddButtonEvents.RequestedAddIssue({ provider })) : $.model,
		PickedMultiplayerItem: ($) => $.evolve({ open: false }).emit(AddButtonEvents.RequestedMultiplayer()),
	},
	view: (h, model) => {
		const { canAttach, disabled, canAddIssue, multiplayer } = h.props
		const hasMenu = canAddIssue || multiplayer !== undefined
		const label = addButtonLabel(h.props)
		const anchorId = h.id('add-button')
		const button = h.button
			.attrs({ type: 'button', id: anchorId, title: label, 'aria-label': label })
			.class('iconbtn')
			.disabled(disabled)
			.on('click', AddButtonMessage.ClickedAdd())
			.children(Icon(h, 'Plus', Plus, { class: 'i' }))
		const issueItems = canAddIssue
			? ISSUE_PROVIDERS.map((provider) =>
					IssueItem(h, {
						key: provider,
						props: { provider },
						onEmit: {
							Picked: ({ connected }) => AddButtonMessage.PickedIssueItem({ provider, connected }),
						},
					}),
				)
			: []
		// The wrapper is `display: contents`: React drew the button and its menu as siblings, and a component's view is one node.
		return h.div.style({ display: 'contents' }).children(
			button,
			hasMenu
				? Menu(h, {
						props: { anchorId, open: model.open, placement: 'above-start' },
						onEmit: { RequestedClose: () => AddButtonMessage.RequestedCloseMenu() },
						slots: {
							body: [
								canAttach
									? MenuItem(h, {
											icon: Icon(h, 'Paperclip', Paperclip, { class: 'i sm', strokeWidth: 1.6 }),
											label: 'Files',
											onSelect: AddButtonMessage.PickedFilesItem(),
										}).key('files')
									: null,
								...issueItems,
								multiplayer && (canAttach || canAddIssue) ? MenuSeparator(h).key('separator') : null,
								multiplayer
									? MenuItem(h, {
											icon: Icon(h, 'Users', Users, { class: 'i sm', strokeWidth: 1.6 }),
											label: 'Multiplayer prompting',
											checked: multiplayer.active,
											detail: multiplayer.detail,
											disabled: multiplayer.disabled,
											onSelect: AddButtonMessage.PickedMultiplayerItem(),
										}).key('multiplayer')
									: null,
							],
						},
					})
				: null,
		)
	},
})

export const ContextMeterProps = Schema.Struct({
	usage: Schema.NullOr(Schema.Struct({ percent: Schema.Number, tokens: Schema.Number, limit: Schema.Number })),
	/** Compacting waits for the agent to finish. */
	running: Schema.Boolean,
	disabled: Schema.Boolean,
	// Whether the page can compact: the React prop was `onCompact`.
	canCompact: Schema.Boolean,
})
export type ContextMeterProps = typeof ContextMeterProps.Type

export const ContextMeterEvents = UiSchema.TaggedEnum({ RequestedCompact: {} })

export const ContextMeterMessage = UiSchema.TaggedEnum({
	ClickedPill: {},
	RequestedCloseMenu: {},
	PickedCompact: {},
})

/**
 * How much of the context window is used, once the agent reports it: quiet below 60%, amber from 80%.
 * Its menu shows the meter and the token counts and offers to compact (`RequestedCompact`).
 */
export const ContextMeter = Html.component({
	name: 'MinimalistContextMeter',
	props: ContextMeterProps,
	model: Schema.Struct({ open: Schema.Boolean }),
	message: ContextMeterMessage,
	events: ContextMeterEvents,
}).make({
	init: () => ({ open: false }),
	update: {
		ClickedPill: ($) => $.evolve({ open: true }),
		RequestedCloseMenu: ($) => $.evolve({ open: false }),
		PickedCompact: ($) => $.evolve({ open: false }).emit(ContextMeterEvents.RequestedCompact()),
	},
	view: (h, model) => {
		const { usage, running, disabled, canCompact } = h.props
		if (usage === null) {
			return h.text('')
		}
		const { percent } = usage
		const high = percent >= 80
		const anchorId = h.id('context-pill')
		// The wrapper is `display: contents`: React drew the pill and its menu as siblings, and a component's view is one node.
		return h.div.style({ display: 'contents' }).children(
			h.button
				.attrs({
					type: 'button',
					id: anchorId,
					title: 'Context used',
					'aria-label': `Context ${percent}% used`,
				})
				.class(percent < 60 ? 'pill quiet' : 'pill')
				.on('click', ContextMeterMessage.ClickedPill())
				.children(
					Icon(h, 'Gauge', Gauge, { class: high ? 'i sm caution' : 'i sm', strokeWidth: 1.6 }),
					`${percent}%`,
				),
			Menu(h, {
				props: { anchorId, open: model.open, placement: 'above-start', width: 260 },
				onEmit: { RequestedClose: () => ContextMeterMessage.RequestedCloseMenu() },
				slots: {
					body: [
						MenuLabel(h).key('label').children('Context window'),
						h.div
							.key('usage')
							.class('ctx')
							.children(
								h.div.children(
									`${percent}% used · ${formatTokens(usage.tokens)} of ${formatTokens(usage.limit)} tokens`,
								),
								h.span
									.class(high ? 'meter high' : 'meter')
									.children(h.i.style({ width: `${Math.min(100, percent)}%` })),
								h.div.class('d').children('The agent compacts on its own when the window fills up.'),
							),
						canCompact ? MenuSeparator(h).key('separator') : null,
						canCompact
							? MenuItem(h, {
									label: 'Compact now',
									detail: running
										? 'Available when the agent finishes'
										: 'Summarize the session so far to free up context',
									disabled: running || disabled,
									onSelect: ContextMeterMessage.PickedCompact(),
								}).key('compact')
							: null,
					],
				},
			}),
		)
	},
})
