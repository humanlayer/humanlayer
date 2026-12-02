import { LAUNCHABLE_CODING_AGENT_VALUES } from '@humanlayer/schemas/coding-agent'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import type { Content, Editor } from '@tiptap/core'
import { Effect } from 'effect'
import { toast } from 'sonner'
import { uuidv7 } from 'uuidv7'

import { navigate } from '@/effect-ui/router.ui'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { getResponseEditorContentPort } from '@/hooks/use-response-editor-content-port'
import { isForkExcludedMessage } from '@/utils/sidebar-transforms'

import type { SessionDetailSession } from './useSessionDetailData.ui'

// `useSessionForkMode(...)` as plain pieces for the session-detail owner. The Model holds a `ForkState` (start from
// `initialForkState`); everything the hook derived is a function of `events`/`session`; each handler is a pure
// transition on the state, plus an Effect for what it did to the editor, the focus store, the DOM or the router.
// The owner runs the Effect from the same `update` that applies the transition. Keyboard bindings are in
// `useSessionForkHotkeys.ui.ts`. `getEditor` is the response editor's accessor (the hook's `continueEditorRef.current?.editor`).

export interface ForkState {
	readonly isForkMode: boolean
	readonly forkContent: Content | null
	readonly selectedForkEventId: string | null
	readonly archiveOnFork: boolean
	// Whether to show the fork selector panel in the sidebar (only via cmd+y or prompt box fork button)
	readonly showForkSelector: boolean
}

export const initialForkState: ForkState = {
	isForkMode: false,
	forkContent: null,
	selectedForkEventId: null,
	archiveOnFork: false,
	showForkSelector: false,
}

export interface ForkableMessage {
	readonly id: string
	readonly role: 'user' | 'assistant'
	readonly content: string | null
	readonly createdAt: ConversationEvent['createdAt']
}

export type EditorAccessor = () => Editor | null | undefined

// The API forks only the agents the daemon launches: an opencode or pi session runs on its own host.
export const canForkSession = (session: SessionDetailSession | undefined): boolean =>
	session !== undefined && LAUNCHABLE_CODING_AGENT_VALUES.some((agent) => agent === session.coding_agent)

export const userMessageCountOf = (events: readonly ConversationEvent[]): number =>
	events.filter((e) => e.role === 'user' && !e.parentToolUseId).length

// ID of the first user message: forking from it is not allowed.
export const firstUserMessageIdOf = (events: readonly ConversationEvent[]): string | null =>
	events.find((e) => e.role === 'user' && !e.parentToolUseId && e.eventType === 'message')?.id ?? null

// Root messages (no parentToolUseId, event_type 'message').
export const forkableMessagesOf = (events: readonly ConversationEvent[]): ForkableMessage[] =>
	events
		.filter((e) => !e.parentToolUseId && e.eventType === 'message' && !isForkExcludedMessage(e.content))
		.map((e) => ({
			id: e.id,
			// SAFETY: root 'message' events are written by the user or the assistant.
			role: e.role as 'user' | 'assistant',
			content: e.content ?? null,
			createdAt: e.createdAt,
		}))

// The selected fork message content for the status bar.
export const forkedFromMessageOf = (state: ForkState, forkableMessages: readonly ForkableMessage[]): string | null => {
	if (!state.isForkMode || !state.selectedForkEventId) {
		return null
	}
	const msg = forkableMessages.find((m) => m.id === state.selectedForkEventId)
	if (!msg?.content) {
		return null
	}
	return msg.content.length > 80 ? `${msg.content.substring(0, 80)}...` : msg.content
}

// `setForkContent`, `setArchiveOnFork`.
export const setForkContent = (state: ForkState, forkContent: Content | null): ForkState => ({ ...state, forkContent })
export const setArchiveOnFork = (state: ForkState, archiveOnFork: boolean): ForkState => ({
	...state,
	archiveOnFork,
})

// `handleForkCancel`, and the reset `handleForkConfirm` does once the fork was sent.
export const cancelFork = (state: ForkState): ForkState => ({
	...state,
	isForkMode: false,
	selectedForkEventId: null,
	archiveOnFork: false,
	showForkSelector: false,
})

// `prefillForkEditorFromEvent`, state half: remember the message as the fork content.
const withForkContent = (
	state: ForkState,
	forkableMessages: readonly ForkableMessage[],
	eventId: string,
): ForkState => {
	const message = forkableMessages.find((m) => m.id === eventId)
	return message?.content ? { ...state, forkContent: message.content } : state
}

// `prefillForkEditorFromEvent`, editor half: set the editor's content unless a shared, fork or denial port owns it.
export const prefillForkEditor = (
	getEditor: EditorAccessor,
	forkableMessages: readonly ForkableMessage[],
	eventId: string,
): Effect.Effect<void> =>
	Effect.sync(() => {
		const message = forkableMessages.find((m) => m.id === eventId)
		if (!message?.content) {
			return
		}
		const editor = getEditor()
		if (!editor) {
			return
		}
		const port = getResponseEditorContentPort(editor)
		if (port?.mode === 'shared' || port?.mode === 'fork' || port?.mode === 'denial') {
			return
		}
		editor.commands.setContent(message.content)
	})

const selectAllInEditor = (getEditor: EditorAccessor): Effect.Effect<void> =>
	Effect.sync(() => {
		getEditor()?.chain().focus().selectAll().run()
	})

export interface ForkTransition {
	readonly state: ForkState
	readonly effect: Effect.Effect<void>
}

// `handleEnterForkMode`. `null` when the session cannot fork or has under two user messages (nothing happens).
// The artifact panel closes first so the fork selector can take the sidebar; the last user message is pre-selected.
export const enterForkMode = (input: {
	readonly state: ForkState
	readonly canFork: boolean
	readonly userMessageCount: number
	readonly forkableMessages: readonly ForkableMessage[]
	readonly selectedArtifactId: string | null
	readonly closeArtifactPanel: Effect.Effect<void>
	readonly getEditor: EditorAccessor
}): ForkTransition | null => {
	const { canFork, userMessageCount, forkableMessages, selectedArtifactId, closeArtifactPanel, getEditor } = input
	if (!canFork || userMessageCount < 2) {
		return null
	}
	const opened: ForkState = { ...input.state, isForkMode: true, showForkSelector: true }
	const lastUserMessage = [...forkableMessages].reverse().find((m) => m.role === 'user')
	const close = selectedArtifactId ? closeArtifactPanel : Effect.void
	if (!lastUserMessage) {
		return { state: opened, effect: close }
	}
	return {
		state: withForkContent(
			{ ...opened, selectedForkEventId: lastUserMessage.id },
			forkableMessages,
			lastUserMessage.id,
		),
		effect: close.pipe(Effect.andThen(prefillForkEditor(getEditor, forkableMessages, lastUserMessage.id))),
	}
}

// `handleForkFromMessage`.
export const forkFromMessage = (input: {
	readonly state: ForkState
	readonly eventId: string
	readonly forkableMessages: readonly ForkableMessage[]
	readonly getEditor: EditorAccessor
}): ForkTransition => ({
	state: withForkContent(
		{ ...input.state, isForkMode: true, selectedForkEventId: input.eventId },
		input.forkableMessages,
		input.eventId,
	),
	effect: prefillForkEditor(input.getEditor, input.forkableMessages, input.eventId).pipe(
		Effect.andThen(selectAllInEditor(input.getEditor)),
	),
})

// `handleForkSelectEvent`: select, prefill, focus the event and scroll it into view.
export const forkSelectEvent = (input: {
	readonly state: ForkState
	readonly eventId: string
	readonly forkableMessages: readonly ForkableMessage[]
	readonly getEditor: EditorAccessor
}): ForkTransition => ({
	state: withForkContent(
		{ ...input.state, selectedForkEventId: input.eventId },
		input.forkableMessages,
		input.eventId,
	),
	effect: prefillForkEditor(input.getEditor, input.forkableMessages, input.eventId).pipe(
		Effect.andThen(
			Effect.sync(() => {
				useFocusStore.getState().setFocusedEventId(input.eventId, 'mouse')
				const element = document.querySelector(`[data-event-id="${input.eventId}"]`)
				element?.scrollIntoView({ behavior: 'smooth', block: 'center' })
			}),
		),
	),
})

// `handleForkSelectionConfirm`.
export const forkSelectionConfirm = (getEditor: EditorAccessor): Effect.Effect<void> => selectAllInEditor(getEditor)

// `forkSession`'s input, as the session actions take it.
export interface ForkSessionInput {
	readonly id: string
	readonly eventId: string
	readonly sourceSessionId: string
	readonly forkAtEventId: string
	readonly text: string
	readonly title: null
	readonly archiveSource: boolean
	readonly sourceSession: {
		readonly task_id: SessionDetailSession['task_id']
		readonly working_directory: SessionDetailSession['working_directory']
		readonly host_id: SessionDetailSession['host_id']
		readonly coding_agent: SessionDetailSession['coding_agent']
		readonly provider: SessionDetailSession['provider']
		readonly model: SessionDetailSession['model']
		readonly permissions_mode: 'default' | 'accept_edits' | 'bypass'
		readonly resource_owner_user_id: SessionDetailSession['resource_owner_user_id']
	}
}

// `handleForkConfirm(text)`: creates the fork and navigates to it. Succeeds with `true` once forked (the owner then
// applies `cancelFork`), `false` when nothing was sent (no selection, empty text, no session) or when forking failed
// (the user gets a toast and goes back to the source session).
export const forkConfirm = (input: {
	readonly state: ForkState
	readonly text: string
	readonly session: SessionDetailSession | undefined
	readonly sessionId: string
	readonly forkSession: (input: ForkSessionInput) => unknown
}): Effect.Effect<boolean> => {
	const { state, text, session, sessionId, forkSession } = input
	if (!state.selectedForkEventId || !text.trim() || !session) {
		return Effect.succeed(false)
	}
	const forkAtEventId = state.selectedForkEventId
	const newSessionId = uuidv7()
	const newEventId = uuidv7()
	return Effect.sync(() => {
		try {
			forkSession({
				id: newSessionId,
				eventId: newEventId,
				sourceSessionId: sessionId,
				forkAtEventId,
				text: text.trim(),
				title: null,
				archiveSource: state.archiveOnFork,
				sourceSession: {
					task_id: session.task_id,
					working_directory: session.working_directory,
					host_id: session.host_id,
					coding_agent: session.coding_agent,
					provider: session.provider,
					model: session.model,
					// SAFETY: a forkable session runs in one of these three modes.
					permissions_mode: session.permissions_mode as 'default' | 'accept_edits' | 'bypass',
					resource_owner_user_id: session.resource_owner_user_id,
				},
			})
			return true
		} catch {
			return false
		}
	}).pipe(
		Effect.flatMap((forked) =>
			forked
				? navigate({ to: '/sessions/$sessionId', params: { sessionId: newSessionId } }).pipe(Effect.as(true))
				: Effect.sync(() => {
						toast.error('Failed to fork the session')
					}).pipe(
						Effect.andThen(navigate({ to: '/sessions/$sessionId', params: { sessionId } })),
						Effect.as(false),
					),
		),
	)
}
