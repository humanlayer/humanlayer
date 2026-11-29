import type {
	ArtifactDeliveryCapability,
	ArtifactDeliveryMode,
	ArtifactDeliveryResult,
} from '@humanlayer/ui/artifact-viewer-v2'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { exportDiffComments } from '@humanlayer/ui/lib/diff-review/export-diff-comments'
import type { ProjectedDiffThread } from '@humanlayer/ui/lib/diff-review/project-diff-comments'
import { Effect, Stream } from 'effect'
import { uuidv7 } from 'uuidv7'

import { getArtifactDeliveryCapability } from '@/components/comment-delivery/useArtifactDeliveryCapability'
import { sessionRowStream } from '@/components/comment-delivery/useSessionDeliveryCapability.ui'
import { createSessionEditorDeliveryPort } from '@/components/diffs/delivery/session-editor-delivery-port'
import { SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { type HotkeyPress, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { readApi } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import type { HotkeyScope } from '@/hooks/hotkeys/scopes'

import { executeDiffFeedbackDelivery } from './executeDiffFeedbackDelivery'
import { exportDiffFeedback } from './export-diff-feedback'
import type { DiffFeedbackDeliveryTarget } from './use-diff-feedback-delivery'

// `useDiffFeedbackDelivery({ taskId, threads, target, hotkeyScopes })` as plain state transitions, Streams and Effects.
// The hook's `useState`s and `pendingRef` are one value in the consumer's Model (`DiffFeedbackDeliveryProgress`):
//   mode:       `deliveryModeStream()` and `setDeliveryMode(mode)` from `useDeliveryPreference.ui`.
//   capability: `diffFeedbackDeliveryCapabilityStream({ taskId, target })` (schema: `opaque<ArtifactDeliveryCapability>()`).
//   openThreads: `openDiffThreadsOf(threads)`, in `view` and in `update`.
//   deliverAll / copyAll / deliverThread: `const next = beginDiffFeedbackDelivery(progress)`: null when one is pending
//       (do nothing), else put it in the Model and run `deliverDiffFeedback({ ... })`; put `settleDiffFeedbackDelivery(outcome)`
//       in the Model when it answers. `deliverAll` and `copyAll` pass every open thread, `deliverThread` the one whose
//       `root.id` is the id (and does nothing when there is none). `copyAll` passes the mode from the Model and `forceCopy`.
//   resolveSentComments: when `progress.recoveryRootIds` is not null and nothing is pending, set
//       `beginDiffCommentResolution(progress)` and run `resolveSentDiffComments({ taskId, rootCommentIds })`.
//   Alt+C:      declare `diffFeedbackHotkeyStream(hotkeyScopes)` only while there are open threads; on a press do nothing
//       when pending, else deliver every open thread in the Model's mode.
// Every Effect never fails and ends with an outcome. A throw while exporting or sending settles as a failure, so `pending`
// can't stay set. `DiffFeedbackDeliveryTarget` is still the type of `use-diff-feedback-delivery.ts`.

export interface DiffFeedbackDeliveryProgress {
	readonly pending: boolean
	readonly error: string | null
	readonly recoveryRootIds: readonly string[] | null
}

export const idleDiffFeedbackDelivery: DiffFeedbackDeliveryProgress = {
	pending: false,
	error: null,
	recoveryRootIds: null,
}

export interface DiffFeedbackDeliveryOutcome {
	readonly result: ArtifactDeliveryResult
	readonly error: string | null
	readonly recoveryRootIds: readonly string[] | null
}

// A delivery or a copy starts from a clean slate; null while another operation is pending.
export const beginDiffFeedbackDelivery = (
	progress: DiffFeedbackDeliveryProgress,
): DiffFeedbackDeliveryProgress | null =>
	progress.pending ? null : { pending: true, error: null, recoveryRootIds: null }

// `resolveSentComments` keeps the error and the ids until the batch answers; null when there is nothing to resolve or
// something pending.
export const beginDiffCommentResolution = (
	progress: DiffFeedbackDeliveryProgress,
): DiffFeedbackDeliveryProgress | null =>
	progress.recoveryRootIds === null || progress.pending ? null : { ...progress, pending: true }

export const settleDiffFeedbackDelivery = (outcome: DiffFeedbackDeliveryOutcome): DiffFeedbackDeliveryProgress => ({
	pending: false,
	error: outcome.error,
	recoveryRootIds: outcome.recoveryRootIds,
})

export const openDiffThreadsOf = (threads: readonly ProjectedDiffThread[]): ProjectedDiffThread[] =>
	threads.filter((thread) => !thread.root.is_deleted && !thread.root.is_resolved)

// The hook's value, without its setters and callbacks: `resolveSentComments` was a function only while `hasRecovery`.
export interface DiffFeedbackDeliveryView {
	readonly capability: ArtifactDeliveryCapability
	readonly mode: ArtifactDeliveryMode
	readonly count: number
	readonly pending: boolean
	readonly error: string | null
	readonly hasRecovery: boolean
}

export const diffFeedbackDeliveryViewOf = (input: {
	readonly capability: ArtifactDeliveryCapability
	readonly mode: ArtifactDeliveryMode
	readonly openThreads: readonly ProjectedDiffThread[]
	readonly progress: DiffFeedbackDeliveryProgress
}): DiffFeedbackDeliveryView => ({
	capability: input.capability,
	mode: input.mode,
	count: input.openThreads.length,
	pending: input.progress.pending,
	error: input.progress.error,
	hasRecovery: input.progress.recoveryRootIds !== null,
})

export const TASK_DIFF_CAPABILITY: ArtifactDeliveryCapability = { kind: 'send', sessionId: 'task-diff-draft' }

const sameCapability = (left: ArtifactDeliveryCapability, right: ArtifactDeliveryCapability): boolean =>
	JSON.stringify(left) === JSON.stringify(right)

// A task page drafts a new session, so it always sends; a session page reads the session's row.
export const diffFeedbackDeliveryCapabilityStream = (input: {
	readonly taskId: string
	readonly target: DiffFeedbackDeliveryTarget
}): Stream.Stream<ArtifactDeliveryCapability> => {
	const { taskId, target } = input
	if (target.kind === 'task') {
		return Stream.make(TASK_DIFF_CAPABILITY)
	}
	return sessionRowStream(target.sessionId).pipe(
		Stream.map((session) => getArtifactDeliveryCapability(session, taskId)),
		Stream.changesWith(sameCapability),
	)
}

// `useHotkeys('alt+c', ...)`: the press prevents the browser's default, as the hook's callback did.
export const diffFeedbackHotkeyStream = (hotkeyScopes: readonly HotkeyScope[]): Stream.Stream<HotkeyPress> =>
	hotkeyStream('alt+c', { scopes: [...hotkeyScopes], preventDefault: true })

const NO_OPEN_FEEDBACK = 'There is no open diff feedback to deliver.'
const COULD_NOT_COPY = 'Diff feedback could not be copied.'
const COULD_NOT_DELIVER = 'Feedback could not be delivered.'
const COULD_NOT_RESOLVE = 'Sent, but diff comments could not be resolved.'

const failedOutcome = (message: string): DiffFeedbackDeliveryOutcome => ({
	result: { kind: 'failed', message },
	error: message,
	recoveryRootIds: null,
})

const syncInternalOrThrow = () => {
	const internal = readBridge(SyncInternalBridge)
	if (internal === null) {
		throw new Error('Sync is not ready')
	}
	return internal
}

// The batch resolver: resolve on the server, then wait for the sync layer to confirm it.
const resolveBatchPromise = async (taskId: string, rootCommentIds: readonly string[]): Promise<void> => {
	const response = await readApi().client.diffComments.resolveBatch({ taskId, rootCommentIds: [...rootCommentIds] })
	await syncInternalOrThrow().confirmTx.diffComments(response.transactionId)
}

// `resolveSentComments()`, once `beginDiffCommentResolution` allowed it.
export const resolveSentDiffComments = (input: {
	readonly taskId: string
	readonly rootCommentIds: readonly string[]
}): Effect.Effect<DiffFeedbackDeliveryOutcome> => {
	const { taskId, rootCommentIds } = input
	const failed: DiffFeedbackDeliveryOutcome = {
		result: { kind: 'delivered-resolution-failed', rootCommentIds },
		error: COULD_NOT_RESOLVE,
		recoveryRootIds: rootCommentIds,
	}
	return Effect.tryPromise(() => resolveBatchPromise(taskId, rootCommentIds)).pipe(
		Effect.as<DiffFeedbackDeliveryOutcome>({
			result: { kind: 'delivered-and-resolved' },
			error: null,
			recoveryRootIds: null,
		}),
		Effect.catch(() => Effect.succeed(failed)),
		Effect.catchDefect(() => Effect.succeed(failed)),
	)
}

// The hook's `execute`: `threads` are the threads to deliver (every open one, or the one asked for). On a task page
// the feedback goes to a new draft session; on a session page it is copied (`forceCopy`, or a copy-only capability) or sent.
export const deliverDiffFeedback = (input: {
	readonly taskId: string
	readonly target: DiffFeedbackDeliveryTarget
	readonly capability: ArtifactDeliveryCapability
	readonly threads: readonly ProjectedDiffThread[]
	readonly mode: ArtifactDeliveryMode
	readonly forceCopy: boolean
}): Effect.Effect<DiffFeedbackDeliveryOutcome> => {
	const { taskId, target, capability, threads, mode, forceCopy } = input
	return Effect.gen(function* () {
		const comments = yield* Effect.sync(() => exportDiffComments(threads))
		if (comments.rootCommentIds.length === 0) {
			return failedOutcome(NO_OPEN_FEEDBACK)
		}

		if (target.kind === 'task') {
			yield* navigate({
				to: '/sessions/draft',
				search: {
					taskId,
					slashCommand: '/rpi:iterate-implementation',
					prompt: comments.xml,
					diffCommentDeliveryMode: mode,
					diffCommentRootIds: [...comments.rootCommentIds],
				},
			})
			return { result: { kind: 'delivered' }, error: null, recoveryRootIds: null } as const
		}

		// One port per delivery: its captures only live from `capture()` to `clearIfUnchanged`, and only one delivery runs at a time.
		const editorPort = createSessionEditorDeliveryPort(target.sessionId)
		const capture = editorPort.capture()
		const feedback = exportDiffFeedback(capture.text, comments)
		if (forceCopy || capability.kind === 'copy') {
			return yield* Effect.tryPromise(() => navigator.clipboard.writeText(feedback.text)).pipe(
				Effect.as<DiffFeedbackDeliveryOutcome>({
					result: { kind: 'copied' },
					error: null,
					recoveryRootIds: null,
				}),
				Effect.catch(() => Effect.succeed(failedOutcome(COULD_NOT_COPY))),
			)
		}

		const result = yield* Effect.promise(() =>
			executeDiffFeedbackDelivery({
				intent: capability.kind === 'queue' ? 'queue' : 'send',
				mode,
				feedback,
				editorCapture: capture,
				dispatch: (intent, text) =>
					readApi().client.sessions.v2.continue({
						sessionId: target.sessionId,
						messageId: uuidv7(),
						eventId: uuidv7(),
						text,
						intent,
					}),
				confirm: async (acceptance) => {
					const { confirmTx } = syncInternalOrThrow()
					if (acceptance.kind === 'queued') {
						await confirmTx.queuedMessages(acceptance.transactionId)
					} else {
						await confirmTx.sessions(acceptance.transactionId)
					}
				},
				clearEditorIfUnchanged: (captureId) => editorPort.clearIfUnchanged(captureId),
				resolveBatch: (rootCommentIds) => resolveBatchPromise(taskId, rootCommentIds),
			}),
		)
		if (result.kind === 'failed') {
			return { result, error: result.message, recoveryRootIds: null }
		}
		if (result.kind === 'delivered-resolution-failed') {
			return { result, error: COULD_NOT_RESOLVE, recoveryRootIds: result.rootCommentIds }
		}
		return { result, error: null, recoveryRootIds: null }
	}).pipe(Effect.catchDefect(() => Effect.succeed(failedOutcome(COULD_NOT_DELIVER))))
}
