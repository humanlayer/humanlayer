import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import type { CollaborationIdentity } from '@humanlayer/ui/lib/collaboration-colors'
import { responseEditorCarets } from '@humanlayer/ui/lib/response-editor-carets'
import { Editor } from '@tiptap/core'
import Collaboration from '@tiptap/extension-collaboration'
import Placeholder from '@tiptap/extension-placeholder'
import StarterKit from '@tiptap/starter-kit'
import { Effect, Queue, Schema, Stream, Struct } from 'effect'

import { resolveCollaborationIdentities } from '@/hooks/session-detail/response-editor-presence'
import type {
	SharedResponseOwner,
	SharedResponseStatus,
} from '@/hooks/session-detail/use-response-editor-collaboration'
import {
	type ResponseEditorCollaboration,
	responseEditorCollaborationStream,
	sharedResponseOptionsFromKey,
} from '@/hooks/session-detail/use-response-editor-collaboration.ui'
import { type SendMessageKeybinding, useSettingsStore } from '@/hooks/stores/settingsStore'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { Composer, ComposerProps, enterActionOf } from '@/minimalist/components/Composer.ui'
import { SuggestionList, Suggestions, suggestionListTakesKey } from '@/minimalist/components/Suggestions.ui'
import type { SlashCommand } from '@/minimalist/lib/data'
import type { ComposerSettings, ModelOption } from '@/minimalist/lib/models'
import { applyTextChange, caretOffset, positionAt, promptText } from '@/minimalist/lib/shared-prompt'
import type { Attachment } from '@/minimalist/lib/use-attachments'
import { attachmentsBlocked, attachmentsMetadata } from '@/minimalist/lib/use-attachments.ui'
import { getTextFromContent } from '@/utils/tiptap-content'

// How long the first Esc keeps the stop armed.
const STOP_ARMED_MS = 1500

const EMPTY_COMMANDS: SlashCommand[] = []

const Files = Schema.Array(Schema.instanceOf(File))

const IssueProvider = Schema.Literals(['linear', 'github', 'jira'])

const SendKey = Schema.Literals(['enter', 'mod+enter'])

const NO_IDENTITIES: ReadonlyMap<string, CollaborationIdentity> = new Map()

// What the shared document is keyed by: the parent keys this component by the same four values.
const SharedKey = Schema.Struct({
	organizationId: Schema.String,
	sessionId: Schema.String,
	memberId: Schema.String,
	contentAccess: Schema.Literals(['read-write', 'read-only']),
})

const keyOf = (key: typeof SharedKey.Type) =>
	`${key.organizationId}:${key.sessionId}:${key.memberId}:${key.contentAccess}`

/** Shown only while the prompt can't be edited; when connected, the header already says who can prompt. */
const STATUS_LABELS: Record<SharedResponseStatus, string | null> = {
	connecting: 'Connecting…',
	connected: null,
	reconnecting: 'Reconnecting…',
	'view-only': 'Shared prompt · view only',
	'access-lost': 'Shared prompt · no access',
}

const EDITOR_ATTRIBUTES = {
	'aria-label': 'Message the agent',
	role: 'textbox',
	'aria-multiline': 'true',
	class: 'shared-prompt',
}

export const SharedComposerProps = Schema.Struct({
	...Struct.omit(ComposerProps.fields, ['value', 'hasPromptInput']),
	/** The shared document: `sharedResponseOptionsFromKey` rebuilds the React `options` from it, the token getter included. */
	options: SharedKey,
	/** Resolves true once the message is accepted, so the shared prompt can clear. */
	send: opaque<(text: string, interrupt: boolean) => Promise<boolean>>(),
})
export type SharedComposerProps = typeof SharedComposerProps.Type

// Everything of the composer's own events except the ones the shared prompt answers itself: text (the document is the
// text), submit and interrupt (`send` takes them).
export const SharedComposerEvents = UiSchema.TaggedEnum({
	RequestedStop: {},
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

const SharedComposerMessage = UiSchema.TaggedEnum({
	ChangedCollaboration: { key: Schema.String, value: opaque<ResponseEditorCollaboration>() },
	ChangedMembers: { members: opaque<OrgMembersState>() },
	ChangedSendKey: { sendKey: SendKey },
	CreatedEditor: { editor: opaque<Editor>(), text: Schema.String },
	UpdatedEditorText: { text: Schema.String, caret: Schema.Number },
	MovedEditorCaret: { caret: Schema.Number },
	PastedFiles: { files: Files },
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
	RequestedSubmitComposer: {},
	RequestedInterruptAndSendComposer: {},
	RequestedStopComposer: {},
	RequestedCompactComposer: {},
	RequestedSettingsComposer: { settings: opaque<ComposerSettings>() },
	RequestedHandoffComposer: { model: opaque<ModelOption>() },
	RequestedClearChipComposer: {},
	RequestedAddFilesComposer: { files: Files },
	RequestedRetryAttachmentComposer: { entry: opaque<Attachment>() },
	RequestedRemoveAttachmentComposer: { id: Schema.String },
	RequestedAddIssueComposer: { provider: IssueProvider },
	RequestedMultiplayerComposer: {},
	RequestedToastComposer: { text: Schema.String },
	CompletedSend: {},
})
type SharedComposerMessage = typeof SharedComposerMessage.Type

// -- Commands ----------------------------------------------------------------------------------------------------------

// The message goes out as the document's text; once it is accepted the prompt clears, unless a teammate kept typing
// while it sent.
const SendSharedPrompt = Command.make(
	'app/minimalist/SendSharedPrompt',
	{
		args: {
			editor: opaque<Editor>(),
			interrupt: Schema.Boolean,
			send: opaque<(text: string, interrupt: boolean) => Promise<boolean>>(),
		},
	},
	({ editor, interrupt, send }) =>
		Effect.tryPromise({
			try: async () => {
				const captured = JSON.stringify(editor.getJSON())
				if (await send(getTextFromContent(editor.getJSON()), interrupt)) {
					if (!editor.isDestroyed && JSON.stringify(editor.getJSON()) === captured) {
						editor.commands.clearContent()
					}
				}
			},
			catch: () => 'failed' as const,
		}).pipe(Effect.ignore, Effect.as(SharedComposerMessage.CompletedSend())),
)

const ApplyPromptText = Command.make(
	'app/minimalist/ApplySharedPromptText',
	{ args: { editor: opaque<Editor>(), value: Schema.String } },
	({ editor, value }) =>
		Effect.sync(() => {
			if (!editor.isDestroyed) {
				applyTextChange(editor, value)
			}
			return Component.noop
		}),
)

const SelectPromptOffset = Command.make(
	'app/minimalist/SelectSharedPromptOffset',
	{ args: { editor: opaque<Editor>(), offset: Schema.Number } },
	({ editor, offset }) =>
		Effect.sync(() => {
			if (!editor.isDestroyed) {
				editor.chain().focus().setTextSelection(positionAt(editor.state.doc, offset)).run()
			}
			return Component.noop
		}),
)

// -- The editor --------------------------------------------------------------------------------------------------------

const EditorArgs = {
	owner: opaque<SharedResponseOwner>(),
	identities: opaque<ReadonlyMap<string, CollaborationIdentity>>(),
	placeholder: Schema.String,
	editable: Schema.Boolean,
	autoFocus: Schema.Boolean,
	acceptsFiles: Schema.Boolean,
	// What the key handler needs to know, in the same tick the key comes: the list's rows, the send key, and whether Esc stops.
	sendKey: SendKey,
	listCount: Schema.Number,
	mentionOpen: Schema.Boolean,
	stopOnEscape: Schema.Boolean,
	canInterrupt: Schema.Boolean,
}

type EditorArgs = Schema.Struct.Type<typeof EditorArgs>

// What React's `useEditor` and `EditorContent` did, in one mount (an element takes one): the editor on the shared
// document with each teammate's caret, its text and caret reported, and the keys the suggestion list and the send key take
// kept from the editor, as the capturing handler around it kept them. A pasted file goes to the page, not the document.
const HostSharedEditor = Mount.makeStream(
	'app/minimalist/HostSharedEditor',
	{ args: EditorArgs },
	(node: HTMLElement, args, changes) =>
		Stream.callback<SharedComposerMessage>(
			Effect.fnUntraced(function* (queue) {
				const state: { args: EditorArgs } = { args }
				const send = (message: SharedComposerMessage) => {
					Queue.offerUnsafe(queue, message)
				}
				const editor = yield* Effect.acquireRelease(
					Effect.sync(
						() =>
							new Editor({
								element: node,
								// Built once per shared document: a fresh array makes the editor reapply its options on every render.
								extensions: [
									StarterKit.configure({
										undoRedo: false,
										heading: false,
										bold: false,
										italic: false,
										strike: false,
										code: false,
										codeBlock: false,
										bulletList: false,
										orderedList: false,
										listItem: false,
										blockquote: false,
										horizontalRule: false,
										dropcursor: false,
										link: false,
									}),
									Collaboration.configure({
										document: args.owner.binding.document,
										field: 'response',
									}),
									responseEditorCarets(args.owner.binding.awareness, () => state.args.identities),
									Placeholder.configure({ placeholder: () => state.args.placeholder }),
								],
								editable: args.editable,
								editorProps: {
									attributes: EDITOR_ATTRIBUTES,
									handleKeyDown: (_view, event) => {
										const press = {
											key: event.key,
											shift: event.shiftKey,
											ctrl: event.ctrlKey,
											alt: event.altKey,
											meta: event.metaKey,
											composing: event.isComposing,
										}
										const current = state.args
										return (
											suggestionListTakesKey(
												{ count: current.listCount, mention: current.mentionOpen },
												press,
											) ||
											(current.stopOnEscape && press.key === 'Escape') ||
											enterActionOf(press, current.sendKey, current.canInterrupt) !== null
										)
									},
								},
								onCreate: ({ editor: created }) => {
									send(
										SharedComposerMessage.CreatedEditor({
											editor: created,
											text: promptText(created.state.doc),
										}),
									)
									if (state.args.autoFocus) {
										created.commands.focus('end')
									}
								},
								onUpdate: ({ editor: updated }) =>
									send(
										SharedComposerMessage.UpdatedEditorText({
											text: promptText(updated.state.doc),
											caret: caretOffset(updated.state.doc, updated.state.selection.head),
										}),
									),
								onSelectionUpdate: ({ editor: moved }) =>
									send(
										SharedComposerMessage.MovedEditorCaret({
											caret: caretOffset(moved.state.doc, moved.state.selection.head),
										}),
									),
							}),
					),
					(created) => Effect.sync(() => created.destroy()),
				)
				const onPaste = (event: ClipboardEvent) => {
					const files = event.clipboardData?.files
					if (state.args.acceptsFiles && files && files.length > 0) {
						event.preventDefault()
						send(SharedComposerMessage.PastedFiles({ files: Array.from(files) }))
					}
				}
				yield* Effect.acquireRelease(
					Effect.sync(() => node.addEventListener('paste', onPaste)),
					() => Effect.sync(() => node.removeEventListener('paste', onPaste)),
				)
				yield* Stream.runForEach(changes, (next) =>
					Effect.sync(() => {
						state.args = next
						// The editor keeps the editable flag it was created with, usually while still connecting.
						if (!editor.isDestroyed && editor.isEditable !== next.editable) {
							editor.setEditable(next.editable)
						}
					}),
				).pipe(Effect.forkScoped)
			}),
		),
)

// -- The composer ------------------------------------------------------------------------------------------------------

/**
 * The composer while teammates may prompt the session: one prompt everyone edits at once, with each teammate's caret and
 * selection in their color. Built on the same shared document, presence, and caret plugin as the standard session input.
 * The `above` slot sits above the input, as the composer's does; every event of the composer is an event here except the
 * ones the shared prompt answers itself. `send` resolves true once the message is accepted, so the prompt can clear:
 *   SharedComposer(h, {
 *     key: `${organizationId}:${sessionId}:${memberId}:${contentAccess}`,
 *     props: { ...composerProps, options: { organizationId, sessionId, memberId, contentAccess }, send },
 *     onEmit: { RequestedStop: () => ..., ... },
 *     slots: { above: ... },
 *   })
 * Key it by the same four values, as the React parent did: a new document is a new instance.
 */
export const SharedComposer = Html.component({
	name: 'MinimalistSharedComposer',
	props: SharedComposerProps,
	model: Schema.Struct({
		sendKey: SendKey,
		collaboration: Schema.NullOr(
			Schema.Struct({ key: Schema.String, value: opaque<ResponseEditorCollaboration>() }),
		),
		identities: opaque<ReadonlyMap<string, CollaborationIdentity>>(),
		editor: Schema.NullOr(opaque<Editor>()),
		text: Schema.String,
		caret: Schema.NullOr(Schema.Number),
		sending: Schema.Boolean,
		stopArmed: Schema.Boolean,
	}),
	message: SharedComposerMessage,
	events: SharedComposerEvents,
	slots: ['above'],
	restore: false,
}).make({
	init: () => ({
		sendKey: useSettingsStore.getState().sendMessageKeybinding,
		collaboration: null,
		identities: NO_IDENTITIES,
		editor: null,
		text: '',
		caret: null,
		sending: false,
		stopArmed: false,
	}),
	update: ($, message) => {
		const { props, model } = $
		const status = model.collaboration?.value.status
		const send = (interrupt: boolean) => {
			const { editor } = model
			const files = props.attachments?.files ?? []
			if (
				!editor ||
				status !== 'connected' ||
				props.disabled ||
				props.submitDisabled ||
				attachmentsBlocked(files) ||
				model.sending ||
				(!model.text.trim() && attachmentsMetadata(files).length === 0)
			) {
				return model
			}
			return $.evolve({ sending: true }).run(SendSharedPrompt.make({ editor, interrupt, send: props.send }))
		}
		return SharedComposerMessage.match(message, {
			ChangedCollaboration: ({ key, value }) =>
				$.evolve({
					collaboration: { key, value },
					editor: value.status === 'access-lost' ? null : model.editor,
				}),
			ChangedMembers: ({ members }) =>
				$.evolve({ identities: resolveCollaborationIdentities(members.membersMap) }),
			ChangedSendKey: ({ sendKey }) => $.evolve({ sendKey }),
			CreatedEditor: ({ editor, text }) => $.evolve({ editor, text }),
			UpdatedEditorText: ({ text, caret }) => $.evolve({ text, caret }),
			MovedEditorCaret: ({ caret }) => $.evolve({ caret }),
			PastedFiles: ({ files }) => $.emit(SharedComposerEvents.RequestedAddFiles({ files })),
			ElapsedStopArm: () => $.evolve({ stopArmed: false }),
			RequestedChangeSuggestions: ({ value }) =>
				model.editor ? $.run(ApplyPromptText.make({ editor: model.editor, value })) : model,
			RequestedSelectionSuggestions: ({ position }) =>
				model.editor ? $.run(SelectPromptOffset.make({ editor: model.editor, offset: position })) : model,
			PressedKeySuggestions: (press) => {
				if (press.key === 'Escape' && props.running && props.canStop) {
					return model.stopArmed
						? $.evolve({ stopArmed: false }).emit(SharedComposerEvents.RequestedStop())
						: $.evolve({ stopArmed: true })
				}
				const action = enterActionOf(
					press,
					model.sendKey,
					props.running === true && props.canInterruptAndSend === true,
				)
				return action ? send(action === 'interrupt') : model
			},
			RequestedSubmitComposer: () => send(false),
			RequestedInterruptAndSendComposer: () => (props.canInterruptAndSend ? send(true) : model),
			RequestedStopComposer: () => $.emit(SharedComposerEvents.RequestedStop()),
			RequestedCompactComposer: () => $.emit(SharedComposerEvents.RequestedCompact()),
			RequestedSettingsComposer: ({ settings }) => $.emit(SharedComposerEvents.RequestedSettings({ settings })),
			RequestedHandoffComposer: ({ model: picked }) =>
				$.emit(SharedComposerEvents.RequestedHandoff({ model: picked })),
			RequestedClearChipComposer: () => $.emit(SharedComposerEvents.RequestedClearChip()),
			RequestedAddFilesComposer: ({ files }) => $.emit(SharedComposerEvents.RequestedAddFiles({ files })),
			RequestedRetryAttachmentComposer: ({ entry }) =>
				$.emit(SharedComposerEvents.RequestedRetryAttachment({ entry })),
			RequestedRemoveAttachmentComposer: ({ id }) =>
				$.emit(SharedComposerEvents.RequestedRemoveAttachment({ id })),
			RequestedAddIssueComposer: ({ provider }) => $.emit(SharedComposerEvents.RequestedAddIssue({ provider })),
			RequestedMultiplayerComposer: () => $.emit(SharedComposerEvents.RequestedMultiplayer()),
			RequestedToastComposer: ({ text }) => $.emit(SharedComposerEvents.RequestedToast({ text })),
			CompletedSend: () => $.evolve({ sending: false }),
		})
	},
	subscriptions: ({ props, model }) => {
		const { options } = props
		return [
			Subscription.make(
				'send-key',
				zustandStream(useSettingsStore, (state) => state.sendMessageKeybinding).pipe(
					Stream.map((sendKey: SendMessageKeybinding) => SharedComposerMessage.ChangedSendKey({ sendKey })),
				),
			),
			model.stopArmed &&
				Subscription.make(
					'stop-armed',
					Stream.fromEffect(Effect.sleep(`${STOP_ARMED_MS} millis`)).pipe(
						Stream.map(() => SharedComposerMessage.ElapsedStopArm()),
					),
				),
			Subscription.make(
				'org-members',
				orgMembersStream().pipe(Stream.map((members) => SharedComposerMessage.ChangedMembers({ members }))),
			),
			Subscription.make(
				'response-collaboration',
				[options.organizationId, options.sessionId, options.memberId, options.contentAccess],
				([organizationId, sessionId, memberId, contentAccess]) =>
					// The editor is destroyed with its element, before the document goes with the Subscription.
					responseEditorCollaborationStream(
						sharedResponseOptionsFromKey({ organizationId, sessionId, memberId, contentAccess }),
						() => undefined,
					).pipe(
						Stream.map((value) =>
							SharedComposerMessage.ChangedCollaboration({
								key: keyOf({ organizationId, sessionId, memberId, contentAccess }),
								value,
							}),
						),
					),
			),
		]
	},
	view: (h, model) => {
		const { props } = h
		const shared = model.collaboration?.key === keyOf(props.options) ? model.collaboration.value : null
		if (!shared || shared.status === 'access-lost') {
			return h.div
				.attr('role', 'status')
				.class('note')
				.children(
					shared?.status === 'access-lost'
						? 'You no longer have access to the shared prompt'
						: 'Connecting to the shared prompt…',
				)
		}
		const { status } = shared
		const running = props.running === true
		const writable = status === 'connected'
		const editable = writable && !props.disabled
		const statusLabel = STATUS_LABELS[status]
		return Suggestions(h, {
			props: {
				value: model.text,
				commands: props.commands ?? EMPTY_COMMANDS,
				mentionScope: props.mentionScope,
				caret: model.caret,
				takesKey: (press) =>
					(running && props.canStop === true && press.key === 'Escape') ||
					enterActionOf(press, model.sendKey, running && props.canInterruptAndSend === true) !== null,
			},
			onEmit: {
				RequestedChange: ({ value }) => SharedComposerMessage.RequestedChangeSuggestions({ value }),
				RequestedSelection: ({ position }) => SharedComposerMessage.RequestedSelectionSuggestions({ position }),
				PressedKey: (press) => SharedComposerMessage.PressedKeySuggestions(press),
			},
			view: (suggestions) =>
				Composer(h, {
					props: {
						...Struct.omit(props, ['options', 'send', 'commands', 'mentionScope']),
						value: model.text,
						hasPromptInput: true,
						submitDisabled: !writable || model.sending || props.submitDisabled,
					},
					onEmit: {
						RequestedChange: () => undefined,
						RequestedSubmit: () => SharedComposerMessage.RequestedSubmitComposer(),
						RequestedInterruptAndSend: () => SharedComposerMessage.RequestedInterruptAndSendComposer(),
						RequestedStop: () => SharedComposerMessage.RequestedStopComposer(),
						RequestedCompact: () => SharedComposerMessage.RequestedCompactComposer(),
						RequestedSettings: ({ settings }) =>
							SharedComposerMessage.RequestedSettingsComposer({ settings }),
						RequestedHandoff: ({ model: picked }) =>
							SharedComposerMessage.RequestedHandoffComposer({ model: picked }),
						RequestedClearChip: () => SharedComposerMessage.RequestedClearChipComposer(),
						RequestedAddFiles: ({ files }) => SharedComposerMessage.RequestedAddFilesComposer({ files }),
						RequestedRetryAttachment: ({ entry }) =>
							SharedComposerMessage.RequestedRetryAttachmentComposer({ entry }),
						RequestedRemoveAttachment: ({ id }) =>
							SharedComposerMessage.RequestedRemoveAttachmentComposer({ id }),
						RequestedAddIssue: ({ provider }) =>
							SharedComposerMessage.RequestedAddIssueComposer({ provider }),
						RequestedMultiplayer: () => SharedComposerMessage.RequestedMultiplayerComposer(),
						RequestedToast: ({ text }) => SharedComposerMessage.RequestedToastComposer({ text }),
					},
					slots: {
						above: h.slots.above,
						promptInput: [
							model.stopArmed && running
								? h.div
										.key('status')
										.class('shared-prompt-status')
										.attr('role', 'status')
										.children('Press Esc again to stop')
								: statusLabel
									? h.div
											.key('status')
											.class('shared-prompt-status')
											.attr('role', 'status')
											.children(statusLabel)
									: null,
							SuggestionList(h, suggestions)?.key('suggestions') ?? null,
							suggestions
								.field(h.div)
								.key('field')
								.children(
									h.div.key('editor').onMount(
										HostSharedEditor({
											owner: shared.owner,
											identities: model.identities,
											placeholder: props.placeholder,
											editable,
											autoFocus: props.autoFocus === true,
											acceptsFiles: props.attachments !== undefined,
											sendKey: model.sendKey,
											listCount: suggestions.items.length,
											mentionOpen: suggestions.items[0]?.kind === 'mention',
											stopOnEscape: running && props.canStop === true,
											canInterrupt: running && props.canInterruptAndSend === true,
										}),
									),
								),
						],
					},
				}),
		})
	},
})
