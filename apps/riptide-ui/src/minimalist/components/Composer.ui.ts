import { Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html, HtmlCommand } from '@effect/ui/html'
import type { ClaudeUsageLimits } from '@humanlayer/schemas/zod/host/usage-limits'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Queue, Schema, Stream } from 'effect'
import { ArrowUp, Square, X } from 'lucide'

import { type SendMessageKeybinding, useSettingsStore } from '@/hooks/stores/settingsStore'
import { ViewportFileDrop } from '@/hooks/useViewportFileDrop.ui'
import { AddButton, AttachmentChips, ContextMeter } from '@/minimalist/components/ComposerControls.ui'
import { ModelPicker, PermissionPicker } from '@/minimalist/components/ModelPicker.ui'
import { Suggestions, SuggestionList } from '@/minimalist/components/Suggestions.ui'
import type { SlashCommand } from '@/minimalist/lib/data.ui'
import type { ComposerSettings, ModelCatalog, ModelOption } from '@/minimalist/lib/models'
import type { ContextUsage } from '@/minimalist/lib/send'
import { enterAction } from '@/minimalist/lib/send-keys'
import type { Attachment } from '@/minimalist/lib/use-attachments.ui'
import { AttachmentList, attachmentsBlocked, attachmentsMetadata } from '@/minimalist/lib/use-attachments.ui'

// How long the first Esc keeps the stop armed.
const STOP_ARMED_MS = 1500

const EMPTY_COMMANDS: SlashCommand[] = []

const Files = Schema.Array(Schema.instanceOf(File))

const IssueProvider = Schema.Literals(['linear', 'github', 'jira'])

const MentionScopeSchema = Schema.Struct({
	taskId: Schema.NullOr(Schema.String),
	hostId: Schema.NullOr(Schema.String),
	directory: Schema.NullOr(Schema.String),
})

const silent = () => Component.noop

const Textarea = Html.ref('Composer.textarea', 'textarea')

export const ComposerProps = Schema.Struct({
	value: Schema.String,
	placeholder: Schema.String,
	running: Schema.optional(Schema.Boolean),
	disabled: Schema.optional(Schema.Boolean),
	/** Typing stays open; only sending, and actions that send, are off. */
	submitDisabled: Schema.optional(Schema.Boolean),
	/** Why sending is off, shown on the send button. */
	submitBlocked: Schema.optional(Schema.String),
	submitLabel: Schema.optional(Schema.String),
	settings: opaque<ComposerSettings>(),
	catalog: opaque<ModelCatalog>(),
	/** In a session: picking another agent's model hands the conversation off to it (`onHandoff` was given). */
	handoff: Schema.optional(Schema.Boolean),
	handoffBlocked: Schema.optional(Schema.NullOr(Schema.String)),
	context: Schema.optional(Schema.NullOr(opaque<ContextUsage>())),
	chip: Schema.optional(Schema.Struct({ label: Schema.String })),
	autoFocus: Schema.optional(Schema.Boolean),
	/** Bundled skills and discovered host commands; `/` opens a menu of them. */
	commands: Schema.optional(opaque<SlashCommand[]>()),
	/** The files about to be sent. Absent: the page takes no files (the React `attachments` was undefined). */
	attachments: Schema.optional(Schema.Struct({ files: AttachmentList })),
	/** The chosen host's Claude usage; the model pill shows it once it matters. */
	usage: Schema.optional(
		Schema.Struct({ hostName: Schema.String, limits: opaque<ClaudeUsageLimits | null | undefined>() }),
	),
	/** `@` offers the task's documents, plus files when this machine runs the host. */
	mentionScope: Schema.optional(MentionScopeSchema),
	/** `onAddIssue` was given: the + menu offers Linear, GitHub and Jira issues. */
	canAddIssue: Schema.optional(Schema.Boolean),
	/** An attached issue is enough to send, even with nothing typed. */
	hasIssue: Schema.optional(Schema.Boolean),
	multiplayer: Schema.optional(
		Schema.Struct({ active: Schema.Boolean, detail: Schema.String, disabled: Schema.Boolean }),
	),
	/** `onStop` was given. */
	canStop: Schema.optional(Schema.Boolean),
	/** `onInterruptAndSend` was given. */
	canInterruptAndSend: Schema.optional(Schema.Boolean),
	/** `onCompact` was given: the context meter offers it once the window fills up. */
	canCompact: Schema.optional(Schema.Boolean),
	/** The `promptInput` slot replaces the textarea. */
	hasPromptInput: Schema.optional(Schema.Boolean),
})
export type ComposerProps = typeof ComposerProps.Type

export const ComposerEvents = UiSchema.TaggedEnum({
	RequestedChange: { value: Schema.String },
	RequestedSubmit: {},
	RequestedStop: {},
	RequestedInterruptAndSend: {},
	RequestedCompact: {},
	RequestedSettings: { settings: opaque<ComposerSettings>() },
	RequestedHandoff: { model: opaque<ModelOption>() },
	RequestedClearChip: {},
	RequestedAddFiles: { files: Files },
	RequestedRetryAttachment: { entry: opaque<Attachment>() },
	RequestedRemoveAttachment: { id: Schema.String },
	RequestedAddIssue: { provider: IssueProvider },
	RequestedMultiplayer: {},
	RequestedToast: { text: Schema.String },
})

export const ComposerMessage = UiSchema.TaggedEnum({
	ChangedSendKey: { sendKey: Schema.Literals(['enter', 'mod+enter']) },
	UpdatedValue: { value: Schema.String },
	PastedFiles: { files: Files },
	DroppedFiles: { files: Files },
	ElapsedStopArm: {},
	RequestedChangeSuggestions: { value: Schema.String },
	RequestedSelectionSuggestions: { position: Schema.Number },
	PressedKeySuggestions: {
		key: Schema.String,
		shift: Schema.Boolean,
		ctrl: Schema.Boolean,
		alt: Schema.Boolean,
		meta: Schema.Boolean,
		composing: Schema.Boolean,
	},
	ClickedRetryAttachment: { entry: opaque<Attachment>() },
	ClickedRemoveAttachment: { id: Schema.String },
	RequestedAddFilesAddButton: { files: Files },
	RequestedAddIssueAddButton: { provider: IssueProvider },
	RequestedMultiplayerAddButton: {},
	ClickedClearChip: {},
	RequestedSettingsPermissionPicker: { settings: opaque<ComposerSettings>() },
	RequestedCompactContextMeter: {},
	RequestedSettingsModelPicker: { settings: opaque<ComposerSettings>() },
	RequestedHandoffModelPicker: { model: opaque<ModelOption>() },
	RequestedToastModelPicker: { text: Schema.String },
	ClickedStop: {},
	ClickedInterruptAndSend: {},
	ClickedSubmit: {},
})

// What the textarea needs from its node (an element takes one mount): focus on mount when `autoFocus` is on, and pasted
// files, which the framework's `paste` event does not carry. `enabled` says whether the page takes files.
const ControlComposerTextarea = Mount.makeStream(
	'ControlComposerTextarea',
	{ args: { autoFocus: Schema.Boolean, enabled: Schema.Boolean } },
	(node: HTMLTextAreaElement, args, changes) =>
		Stream.callback<File[]>(
			Effect.fnUntraced(function* (queue) {
				const state = { enabled: args.enabled }
				if (args.autoFocus) {
					node.focus()
				}
				const onPaste = (event: ClipboardEvent) => {
					const files = event.clipboardData?.files
					if (state.enabled && files && files.length > 0) {
						event.preventDefault()
						Queue.offerUnsafe(queue, Array.from(files))
					}
				}
				yield* Effect.acquireRelease(
					Effect.sync(() => node.addEventListener('paste', onPaste)),
					() => Effect.sync(() => node.removeEventListener('paste', onPaste)),
				)
				yield* Stream.runForEach(changes, (next) =>
					Effect.sync(() => {
						state.enabled = next.enabled
					}),
				).pipe(Effect.forkScoped)
			}),
		),
)

const canSendOf = (props: ComposerProps): boolean =>
	(props.value.trim().length > 0 ||
		attachmentsMetadata(props.attachments?.files ?? []).length > 0 ||
		props.hasIssue === true) &&
	props.disabled !== true &&
	props.submitDisabled !== true &&
	!attachmentsBlocked(props.attachments?.files ?? [])

export type Press = {
	readonly key: string
	readonly shift: boolean
	readonly ctrl: boolean
	readonly meta: boolean
	readonly composing: boolean
}

// The send key's action for this press: the React `enterAction` over the fields the list reports.
export const enterActionOf = (press: Press, sendKey: SendMessageKeybinding, canInterrupt: boolean) =>
	enterAction(
		{
			key: press.key,
			shiftKey: press.shift,
			metaKey: press.meta,
			ctrlKey: press.ctrl,
			nativeEvent: { isComposing: press.composing },
		},
		sendKey,
		canInterrupt,
	)

const stopsOnEscape = (props: ComposerProps, key: string) =>
	key === 'Escape' && props.running === true && props.canStop === true

/**
 * The one input in the app. On the home screen it launches a task; in a session it sends, queues while the agent
 * runs, or carries denial feedback when an approval is being refused. The `above` slot sits above the input, such as
 * the new-task page's project and host strip; `promptInput` replaces the textarea when `hasPromptInput` is set. Every
 * callback of the React props is an event. The textarea ref of the React props has no port: a parent cannot reach it.
 *   Composer(h, { props: { value, placeholder, settings, catalog }, onEmit: { RequestedChange: ({ value }) => ..., ... },
 *     slots: { above: ..., promptInput: ... } })
 */
export const Composer = Html.component({
	name: 'MinimalistComposer',
	props: ComposerProps,
	model: Schema.Struct({ sendKey: Schema.Literals(['enter', 'mod+enter']), stopArmed: Schema.Boolean }),
	message: ComposerMessage,
	events: ComposerEvents,
	slots: ['above', 'promptInput'],
}).make({
	init: () => ({ sendKey: useSettingsStore.getState().sendMessageKeybinding, stopArmed: false }),
	update: {
		ChangedSendKey: ($, { sendKey }) => $.evolve({ sendKey }),
		UpdatedValue: ($, { value }) => $.emit(ComposerEvents.RequestedChange({ value })),
		PastedFiles: ($, { files }) => $.emit(ComposerEvents.RequestedAddFiles({ files })),
		DroppedFiles: ($, { files }) => $.emit(ComposerEvents.RequestedAddFiles({ files })),
		ElapsedStopArm: ($) => $.evolve({ stopArmed: false }),
		RequestedChangeSuggestions: ($, { value }) => $.emit(ComposerEvents.RequestedChange({ value })),
		RequestedSelectionSuggestions: ($, { position }) =>
			$.run(HtmlCommand.select(Textarea, silent, { start: position, end: position })),
		PressedKeySuggestions: ($, press) => {
			// Esc once arms the stop; a second Esc within a moment stops the agent, so a stray key never interrupts work.
			if (stopsOnEscape($.props, press.key)) {
				return $.model.stopArmed
					? $.evolve({ stopArmed: false }).emit(ComposerEvents.RequestedStop())
					: $.evolve({ stopArmed: true })
			}
			const canInterrupt = $.props.running === true && $.props.canInterruptAndSend === true
			const action = enterActionOf(press, $.model.sendKey, canInterrupt)
			if (!action || !canSendOf($.props)) {
				return $.model
			}
			return action === 'interrupt'
				? $.emit(ComposerEvents.RequestedInterruptAndSend())
				: $.emit(ComposerEvents.RequestedSubmit())
		},
		ClickedRetryAttachment: ($, { entry }) => $.emit(ComposerEvents.RequestedRetryAttachment({ entry })),
		ClickedRemoveAttachment: ($, { id }) => $.emit(ComposerEvents.RequestedRemoveAttachment({ id })),
		RequestedAddFilesAddButton: ($, { files }) => $.emit(ComposerEvents.RequestedAddFiles({ files })),
		RequestedAddIssueAddButton: ($, { provider }) => $.emit(ComposerEvents.RequestedAddIssue({ provider })),
		RequestedMultiplayerAddButton: ($) => $.emit(ComposerEvents.RequestedMultiplayer()),
		ClickedClearChip: ($) => $.emit(ComposerEvents.RequestedClearChip()),
		RequestedSettingsPermissionPicker: ($, { settings }) => $.emit(ComposerEvents.RequestedSettings({ settings })),
		RequestedCompactContextMeter: ($) => $.emit(ComposerEvents.RequestedCompact()),
		RequestedSettingsModelPicker: ($, { settings }) => $.emit(ComposerEvents.RequestedSettings({ settings })),
		RequestedHandoffModelPicker: ($, { model }) => $.emit(ComposerEvents.RequestedHandoff({ model })),
		RequestedToastModelPicker: ($, { text }) => $.emit(ComposerEvents.RequestedToast({ text })),
		ClickedStop: ($) => $.emit(ComposerEvents.RequestedStop()),
		ClickedInterruptAndSend: ($) => $.emit(ComposerEvents.RequestedInterruptAndSend()),
		ClickedSubmit: ($) => $.emit(ComposerEvents.RequestedSubmit()),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'send-key',
			zustandStream(useSettingsStore, (state) => state.sendMessageKeybinding).pipe(
				Stream.map((sendKey) => ComposerMessage.ChangedSendKey({ sendKey })),
			),
		),
		model.stopArmed &&
			Subscription.make(
				'stop-armed',
				Stream.fromEffect(Effect.sleep(`${STOP_ARMED_MS} millis`)).pipe(
					Stream.map(() => ComposerMessage.ElapsedStopArm()),
				),
			),
	],
	view: (h, model) => {
		const { props } = h
		const {
			value,
			placeholder,
			settings,
			catalog,
			chip,
			autoFocus = false,
			commands = EMPTY_COMMANDS,
			attachments,
			multiplayer,
			context,
			usage,
			handoff,
			handoffBlocked,
			submitBlocked,
			submitLabel,
		} = props
		const running = props.running === true
		const disabled = props.disabled === true
		const submitDisabled = props.submitDisabled === true
		const canStop = props.canStop === true
		const canInterruptAndSend = props.canInterruptAndSend === true
		const canSend = canSendOf(props)
		const { sendKey, stopArmed } = model
		return Suggestions(h, {
			props: {
				value,
				commands,
				mentionScope: props.mentionScope,
				takesKey: (press) =>
					stopsOnEscape(props, press.key) ||
					enterActionOf(press, sendKey, running && canInterruptAndSend) !== null,
			},
			onEmit: {
				RequestedChange: ({ value: next }) => ComposerMessage.RequestedChangeSuggestions({ value: next }),
				RequestedSelection: ({ position }) => ComposerMessage.RequestedSelectionSuggestions({ position }),
				PressedKey: (press) => ComposerMessage.PressedKeySuggestions(press),
			},
			view: (suggestions) => {
				const textarea = suggestions
					.textarea(h.textarea)
					.ref(Textarea)
					.attr('aria-label', 'Message the agent')
					.value(value)
					.attr('placeholder', placeholder)
					.disabled(disabled)
					.attr('rows', String(Math.min(10, Math.max(2, value.split('\n').length))))
					.on('input', ({ value: next }) => ComposerMessage.UpdatedValue({ value: next }))
					.onMount(
						ControlComposerTextarea({ autoFocus, enabled: attachments !== undefined }).pipe(
							Mount.map((files) => ComposerMessage.PastedFiles({ files })),
						),
					)
				const stopButton =
					running && canStop && !canSend
						? h.button
								.key('stop')
								.attrs({ type: 'button', title: 'Stop the agent', 'aria-label': 'Stop' })
								.class('send')
								.disabled(disabled)
								.on('click', ComposerMessage.ClickedStop())
								.children(Icon(h, 'Square', Square, { class: 'i sm' }).attr('fill', 'currentColor'))
						: null
				const sendNowButton =
					running && canInterruptAndSend && canSend
						? h.button
								.key('send-now')
								.attrs({
									type: 'button',
									title: `Stop the agent and send this now (${sendKey === 'enter' ? '⌘ Enter' : '⇧⌘ Enter'})`,
								})
								.class('btn ghost')
								.on('click', ComposerMessage.ClickedInterruptAndSend())
								.children('Send now')
						: null
				const submitButton =
					running && !canSend
						? null
						: h.button
								.key('submit')
								.attrs({
									type: 'button',
									title:
										submitBlocked ??
										(running
											? 'Queue. It sends when the agent finishes.'
											: (submitLabel ?? 'Send')),
									'aria-label': submitLabel ?? 'Send',
								})
								.class(running ? 'btn primary' : 'send')
								.disabled(!canSend)
								.on('click', ComposerMessage.ClickedSubmit())
								.children(running ? 'Queue' : Icon(h, 'ArrowUp', ArrowUp, { class: 'i sm' }))
				return h.div
					.attrs({ role: 'group', 'aria-label': 'Message composer' })
					.class('composer-wrap')
					.onMount(
						ViewportFileDrop({ enabled: attachments !== undefined && !disabled }).pipe(
							Mount.map((files) => ComposerMessage.DroppedFiles({ files })),
						),
					)
					.children(
						h.slots.above,
						SuggestionList(h, suggestions)?.key('suggestions'),
						h.div
							.key('composer')
							.class(chip ? 'composer has-chip' : 'composer')
							.children(
								attachments
									? AttachmentChips(h, {
											files: attachments.files,
											disabled,
											onRetry: (entry) => ComposerMessage.ClickedRetryAttachment({ entry }),
											onRemove: (id) => ComposerMessage.ClickedRemoveAttachment({ id }),
										}).key('attachments')
									: null,
								props.hasPromptInput === true ? h.slots.promptInput : textarea.key('textarea'),
								h.div
									.key('bar')
									.class('bar')
									.children(
										attachments || multiplayer
											? AddButton(h, {
													key: 'add',
													props: {
														canAttach: attachments !== undefined,
														disabled,
														canAddIssue: props.canAddIssue === true,
														multiplayer,
													},
													onEmit: {
														RequestedAddFiles: ({ files }) =>
															ComposerMessage.RequestedAddFilesAddButton({ files }),
														RequestedAddIssue: ({ provider }) =>
															ComposerMessage.RequestedAddIssueAddButton({ provider }),
														RequestedMultiplayer: () =>
															ComposerMessage.RequestedMultiplayerAddButton(),
													},
												})
											: null,
										chip
											? h.span
													.key('chip')
													.class('pill chip')
													.children(
														Icon(h, 'X', X, { class: 'i sm' }),
														chip.label,
														h.button
															.attr('type', 'button')
															.class('muted')
															.on('click', ComposerMessage.ClickedClearChip())
															.children('Cancel'),
													)
											: null,
										chip
											? null
											: PermissionPicker(h, {
													key: 'permission',
													props: {
														settings,
														autoMode:
															catalog.models.find(
																(model) => model.value === settings.model,
															)?.autoMode ?? true,
													},
													onEmit: {
														RequestedSettings: ({ settings: next }) =>
															ComposerMessage.RequestedSettingsPermissionPicker({
																settings: next,
															}),
													},
												}),
										chip
											? null
											: ContextMeter(h, {
													key: 'context',
													props: {
														usage: context ?? null,
														running,
														disabled: disabled || submitDisabled,
														canCompact: props.canCompact === true,
													},
													onEmit: {
														RequestedCompact: () =>
															ComposerMessage.RequestedCompactContextMeter(),
													},
												}),
										h.span.key('spacer').class('sp'),
										stopArmed && running
											? h.span
													.key('stop-hint')
													.class('muted stop-hint')
													.attr('role', 'status')
													.children('Press Esc again to stop')
											: null,
										ModelPicker(h, {
											key: 'model',
											props: { settings, catalog, usage, handoff, handoffBlocked },
											onEmit: {
												RequestedSettings: ({ settings: next }) =>
													ComposerMessage.RequestedSettingsModelPicker({ settings: next }),
												RequestedHandoff: ({ model: next }) =>
													ComposerMessage.RequestedHandoffModelPicker({ model: next }),
												RequestedToast: ({ text }) =>
													ComposerMessage.RequestedToastModelPicker({ text }),
											},
										}),
										stopButton,
										sendNowButton,
										submitButton,
									),
							),
					)
			},
		})
	},
})
