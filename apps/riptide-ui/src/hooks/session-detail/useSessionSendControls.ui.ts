import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { isDefinedError } from '@orpc/client'
import type { Editor } from '@tiptap/core'
import { Effect, type Stream } from 'effect'
import { toast } from 'sonner'
import { uuidv7 } from 'uuidv7'

import { requestResponseContinuation } from '@/actions/sessions'
import type { RunningSubAgent } from '@/components/InterruptConfirmDialog.ui'
import { SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { readApi } from '@/effect-ui/query.ui'
import { useDraftsStore } from '@/hooks/stores/draftsStore'
import { type ModelType, useSettingsStore } from '@/hooks/stores/settingsStore'
import { getResponseEditorContentPort, type ResponseEditorSubmission } from '@/hooks/use-response-editor-content-port'
import { optimisticMutation } from '@/hooks/useOptimisticMutation.ui'
import type { sessionActions } from '@/hooks/useSessionActions.ui'
import { captureException } from '@/integrations/sentry/sentry'
import { logger } from '@/lib/logger'
import { recordSendScrollDiagnostic, startSendScrollDiagnostic } from '@/lib/send-scroll-diagnostics'
import type { RiptideApiClient } from '@/orpc/client'

import type { SessionDetailSession } from './useSessionDetailData.ui'
export type PendingInterruptIntent =
	| { kind: 'editor_interrupt_and_send' }
	| { kind: 'queued_send_now'; queuedMessageId: string }

export async function requestInterruptAndSendAndAwaitSync({
	sessionId,
	text,
	sharedSubmission,
	request,
	confirmTx,
}: {
	sessionId: string
	text: string
	sharedSubmission?: ResponseEditorSubmission
	request: RiptideApiClient['sessions']['v2']['continue']
	confirmTx: (transactionId: string) => Promise<void>
}) {
	const response = await requestResponseContinuation({
		input: { sessionId, text, intent: 'interrupt_and_send' },
		request,
		sharedSubmission,
	})
	if (response.kind === 'queued' && !sharedSubmission) throw new Error('interrupt and send unexpectedly queued')
	await confirmTx(response.transactionId)
	return response
}

export function clearLocalInterruptResponse(
	sessionId: string,
	editor: import('@tiptap/core').Editor | null | undefined,
) {
	const mode = getResponseEditorContentPort(editor)?.mode
	if (!mode || mode === 'local') editor?.commands.clearContent()
	useDraftsStore.getState().clearDraft(sessionId)
}

// `useSessionSendControls(...)` as pieces for the session-detail owner. The owner's Model holds
// `isSubmittingContinue: Schema.Boolean` (false) and `pendingInterruptIntent` (it already owned it: it feeds `isModalOpen`).
// `sessionActions` is the owner's `useSessionActions()` value; `getEditor` is `() => continueEditorRef.current?.editor`.
//   handleInterruptCancel: the update sets `pendingInterruptIntent` to null (nothing else; the text stays in the editor).
//   handleContinueSubmit: the update sets `isSubmittingContinue` true when a session exists and runs `continueSubmit`;
//     the Command's result message sets it false once the optimistic transaction settled.
//   handleInterruptConfirm: the update sets `pendingInterruptIntent` to null and runs `interruptConfirm` with the intent it held.

type SessionActions = ReturnType<typeof sessionActions>

export interface SessionSubmitParams {
	readonly text: string
	readonly sharedSubmission?: ResponseEditorSubmission
	readonly model: ModelType
	readonly permissionsMode: 'default' | 'accept_edits' | 'bypass' | 'auto'
}

// `useSettingsStore((s) => s.confirmBeforeInterruptingSubAgents)`.
export const confirmBeforeInterruptingSubAgentsStream = (): Stream.Stream<boolean> =>
	zustandStream(useSettingsStore, (s) => s.confirmBeforeInterruptingSubAgents)

const noop = () => {}

// `handleContinueSubmit`: the optimistic send, then a jump to the new tail. It finishes when the transaction settled
// (the hook's `finally`), so the owner clears `isSubmittingContinue` from the Command's result.
export const continueSubmit = (input: {
	readonly session: SessionDetailSession | undefined
	readonly sessionActions: SessionActions
	readonly jumpToBottom: () => void
	readonly params: SessionSubmitParams
}): Effect.Effect<void> =>
	Effect.gen(function* () {
		const { session, sessionActions, jumpToBottom, params } = input
		if (!session) {
			return
		}
		const transaction = yield* Effect.sync(() => {
			startSendScrollDiagnostic(session.id)
			const messageId = uuidv7()
			const eventId = uuidv7()
			recordSendScrollDiagnostic('before_optimistic_mutation')
			const created = sessionActions.continueV2({
				sessionId: session.id,
				messageId,
				eventId,
				text: params.text,
				intent: 'send',
				sharedSubmission: params.sharedSubmission,
			})
			recordSendScrollDiagnostic('after_optimistic_mutation')
			// The optimistic row is already in rootEvents, so jumpToBottom's retries land on it.
			jumpToBottom()
			recordSendScrollDiagnostic('direct_jump_returned')
			return created
		})
		yield* Effect.promise(() => transaction.isPersisted.promise.then(noop, noop))
		yield* Effect.sync(() => {
			recordSendScrollDiagnostic('optimistic_transaction_settled')
		})
	})

// `handleInterrupt(message)`: silent on success (the optimistic update shows it), a toast on failure.
export const interruptSession = (input: {
	readonly session: SessionDetailSession | undefined
	readonly sessionActions: SessionActions
	readonly jumpToBottom: () => void
	readonly message?: string
}): Effect.Effect<void> =>
	Effect.sync(() => {
		const { session, sessionActions, jumpToBottom, message } = input
		if (!session) {
			return
		}
		const transaction = sessionActions.interruptSession({ sessionId: session.id, message })
		// Interrupt-with-text counts as sending a message; sticky-bottom re-engages once the user message arrives.
		if (message && message.length > 0) {
			jumpToBottom()
		}
		transaction.isPersisted.promise.catch((error: unknown) => {
			toast.error('Failed to interrupt session')
			logger.error('Interrupt session error:', error)
			captureException(error, {
				extra: { action: 'interruptSession', sessionId: session.id, taskId: session.task_id },
			})
		})
	})

export type InterruptGate = 'confirm' | 'interrupt-and-send' | 'interrupt'

// The decision at the top of `handleInterruptWithConfirmation`: ask first (set `pendingInterruptIntent` to
// `{ kind: 'editor_interrupt_and_send' }`), interrupt and send the text, or plain interrupt.
export const interruptGateOf = (input: {
	readonly message?: string
	readonly runningSubAgents: readonly RunningSubAgent[]
	readonly confirmBeforeInterruptingSubAgents: boolean
}): InterruptGate => {
	if (input.message && input.runningSubAgents.length > 0 && input.confirmBeforeInterruptingSubAgents) {
		return 'confirm'
	}
	return input.message ? 'interrupt-and-send' : 'interrupt'
}

// What `handleInterruptWithConfirmation` returned to ContinueSessionInput: `false` preserves the editor text.
export const interruptKeepsEditorText = (gate: InterruptGate): false | undefined =>
	gate === 'interrupt' ? undefined : false

export type SendNowGate = 'confirm' | 'send'

// The decision in `handleSendNow`: ask first (set `pendingInterruptIntent` to `{ kind: 'queued_send_now', queuedMessageId }`) or send.
export const sendNowGateOf = (input: {
	readonly runningSubAgents: readonly RunningSubAgent[]
	readonly confirmBeforeInterruptingSubAgents: boolean
}): SendNowGate => (input.runningSubAgents.length > 0 && input.confirmBeforeInterruptingSubAgents ? 'confirm' : 'send')

// `sendQueuedMessageNow({ sessionId, queuedMessageId })` with the hook's `onError`.
export const sendQueuedMessageNow = (input: {
	readonly sessionActions: SessionActions
	readonly sessionId: string
	readonly queuedMessageId: string
}): Effect.Effect<void> =>
	optimisticMutation(input.sessionActions.sendQueuedMessageNow, {
		sessionId: input.sessionId,
		queuedMessageId: input.queuedMessageId,
	}).pipe(
		Effect.match({
			onSuccess: noop,
			onFailure: (err: unknown) => {
				if (isDefinedError(err) && (err as { code?: string }).code === 'QUEUED_MESSAGE_SEND_FAILED') {
					toast.error('That message was already delivered')
				} else {
					toast.error('Could not send queued message')
				}
				captureException(err instanceof Error ? err : new Error(String(err)), {
					tags: { error_type: 'send_queued_now_failed' },
					extra: { sessionId: input.sessionId },
				})
			},
		}),
	)

// `interruptAndSendMessage({ text, sharedSubmission })` (the hook's mutation): request, wait for sync, then clear the
// local editor, or toast and report on failure. `jumpToBottom` runs as the request starts, as the callers did right after `mutate`.
export const interruptAndSend = (input: {
	readonly sessionId: string
	readonly text: string
	readonly sharedSubmission?: ResponseEditorSubmission
	readonly getEditor: () => Editor | null | undefined
	readonly jumpToBottom: () => void
}): Effect.Effect<void> =>
	Effect.sync(input.jumpToBottom).pipe(
		Effect.andThen(
			Effect.tryPromise(() => {
				const syncInternal = readBridge(SyncInternalBridge)
				if (!syncInternal) {
					throw new Error('useSyncInternal must be used within a SyncProvider')
				}
				return requestInterruptAndSendAndAwaitSync({
					sessionId: input.sessionId,
					text: input.text,
					request: readApi().client.sessions.v2.continue,
					sharedSubmission: input.sharedSubmission,
					confirmTx: syncInternal.confirmTx.sessions,
				})
			}),
		),
		Effect.match({
			onSuccess: () => {
				if (input.sharedSubmission) {
					return
				}
				clearLocalInterruptResponse(input.sessionId, input.getEditor())
			},
			onFailure: (err: unknown) => {
				toast.error('Failed to interrupt and send')
				const cause = err instanceof Error ? err : new Error(String(err))
				captureException(cause, {
					tags: { error_type: 'interrupt_and_send_failed' },
					extra: { sessionId: input.sessionId },
				})
			},
		}),
	)

// `interruptAndSendMessage` for the text the editor holds now: what `handleInterruptWithConfirmation` ran for `interrupt-and-send`.
export const interruptAndSendMessage = (input: {
	readonly sessionId: string
	readonly message: string
	readonly getEditor: () => Editor | null | undefined
	readonly jumpToBottom: () => void
}): Effect.Effect<void> =>
	Effect.suspend(() => {
		const port = getResponseEditorContentPort(input.getEditor())
		return interruptAndSend({
			sessionId: input.sessionId,
			text: input.message,
			sharedSubmission: port?.mode === 'shared' ? port.beginSubmission() : undefined,
			getEditor: input.getEditor,
			jumpToBottom: input.jumpToBottom,
		})
	})

// `handleInterruptConfirm`: runs the deferred intent (the owner has already cleared `pendingInterruptIntent`).
export const interruptConfirm = (input: {
	readonly intent: PendingInterruptIntent | null
	readonly sessionId: string
	readonly sessionActions: SessionActions
	readonly getEditor: () => Editor | null | undefined
	readonly jumpToBottom: () => void
}): Effect.Effect<void> =>
	Effect.suspend(() => {
		const { intent } = input
		if (!intent) {
			return Effect.void
		}
		if (intent.kind === 'queued_send_now') {
			return sendQueuedMessageNow({
				sessionActions: input.sessionActions,
				sessionId: input.sessionId,
				queuedMessageId: intent.queuedMessageId,
			})
		}
		const editor = input.getEditor()
		const port = getResponseEditorContentPort(editor)
		if (port && (port.mode === 'denial' || port.mode === 'fork' || !editor?.isEditable)) {
			return Effect.void
		}
		const message = port?.mode === 'shared' ? port.serialize() : editor?.getText().trim()
		if (!message) {
			return Effect.void
		}
		return interruptAndSend({
			sessionId: input.sessionId,
			text: message,
			sharedSubmission: port?.mode === 'shared' ? port.beginSubmission() : undefined,
			getEditor: input.getEditor,
			jumpToBottom: input.jumpToBottom,
		})
	})
