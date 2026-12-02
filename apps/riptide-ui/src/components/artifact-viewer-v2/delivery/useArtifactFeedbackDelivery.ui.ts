import type {
	ArtifactDeliveryCapability,
	ArtifactDeliveryMode,
	ArtifactDeliveryResult,
	ExportedArtifactFeedback,
} from '@humanlayer/ui/artifact-viewer-v2'
import { Effect } from 'effect'

import {
	confirmSessionDelivery,
	copySessionDelivery,
	dispatchSessionDelivery,
} from '@/components/comment-delivery/useSessionDelivery.ui'

import { executeBulkArtifactDelivery } from './executeBulkArtifactDelivery'

export const MESSAGES = {
	sent: 'Your comments have been sent to the agent.',
	queued: 'Agent is currently working. Your comments have been queued.',
} as const

// `useArtifactFeedbackDelivery(...)` as plain state transitions and Effects for Command bodies. The hook's three
// `useState`s and its `pendingRef` are one value in the consumer's Model (`ArtifactFeedbackDeliveryProgress`):
//   deliver:   if progress.pending, answer `DELIVERY_ALREADY_PENDING`; else set `beginArtifactFeedbackDelivery()` and run
//              `deliverArtifactFeedback({ ... })`
//   copy:      the same with `copyArtifactFeedback(exportFeedback)`
//   resolve:   no `recoveryRootIds` answers `NO_SENT_COMMENTS_TO_RESOLVE`; pending answers `DELIVERY_ALREADY_PENDING`;
//              else set `beginArtifactCommentResolution(progress)` and run `resolveSentArtifactComments({ ... })`
// Every Effect never fails and ends with an outcome: put `settleArtifactFeedbackDelivery(outcome)` in the Model and
// answer `outcome.result`. A throw while exporting or sending settles as a failure, so `pending` can't stay set.

export interface ArtifactFeedbackDeliveryProgress {
	readonly pending: boolean
	readonly error: string | null
	readonly recoveryRootIds: readonly string[] | null
}

export const idleArtifactFeedbackDelivery: ArtifactFeedbackDeliveryProgress = {
	pending: false,
	error: null,
	recoveryRootIds: null,
}

export interface ArtifactFeedbackDeliveryOutcome {
	readonly result: ArtifactDeliveryResult
	readonly error: string | null
	readonly recoveryRootIds: readonly string[] | null
}

export const DELIVERY_ALREADY_PENDING: ArtifactDeliveryResult = {
	kind: 'failed',
	message: 'A delivery operation is already pending.',
}

export const NO_SENT_COMMENTS_TO_RESOLVE: ArtifactDeliveryResult = {
	kind: 'failed',
	message: 'There are no sent comments to resolve.',
}

// `copy` and `deliver` start from a clean slate.
export const beginArtifactFeedbackDelivery = (): ArtifactFeedbackDeliveryProgress => ({
	pending: true,
	error: null,
	recoveryRootIds: null,
})

// `resolveSentComments` keeps the error and the ids until the batch answers.
export const beginArtifactCommentResolution = (
	progress: ArtifactFeedbackDeliveryProgress,
): ArtifactFeedbackDeliveryProgress => ({ ...progress, pending: true })

export const settleArtifactFeedbackDelivery = (
	outcome: ArtifactFeedbackDeliveryOutcome,
): ArtifactFeedbackDeliveryProgress => ({
	pending: false,
	error: outcome.error,
	recoveryRootIds: outcome.recoveryRootIds,
})

const failedOutcome = (message: string): ArtifactFeedbackDeliveryOutcome => ({
	result: { kind: 'failed', message },
	error: message,
	recoveryRootIds: null,
})

const NO_FEEDBACK_TO_COPY = 'There is no open feedback to copy.'
const NO_FEEDBACK_TO_DELIVER = 'There is no open feedback to deliver.'
const COULD_NOT_COPY = 'Feedback could not be copied.'
const COULD_NOT_DELIVER = 'Feedback could not be delivered.'
const COULD_NOT_RESOLVE = 'Sent, but comments could not be resolved.'

// `copy()`: `exportFeedback` returns null once there is nothing open to export.
export const copyArtifactFeedback = (
	exportFeedback: () => ExportedArtifactFeedback | null,
): Effect.Effect<ArtifactFeedbackDeliveryOutcome> =>
	Effect.gen(function* () {
		const feedback = yield* Effect.sync(exportFeedback)
		if (!feedback) {
			return failedOutcome(NO_FEEDBACK_TO_COPY)
		}
		const copied = yield* copySessionDelivery(feedback.markdown, MESSAGES)
		if (copied) {
			return { result: { kind: 'copied' }, error: null, recoveryRootIds: null } as const
		}
		return failedOutcome(COULD_NOT_COPY)
	}).pipe(Effect.catchDefect(() => Effect.succeed(failedOutcome(COULD_NOT_COPY))))

// `deliver(mode)`: a copy-only capability copies; otherwise the feedback is sent and, in `send-and-resolve`, resolved.
// `resolveBatch` is the caller's batch resolver: it fails when the comments could not be resolved.
export const deliverArtifactFeedback = <E>(input: {
	readonly artifactId: string
	readonly capability: ArtifactDeliveryCapability
	readonly mode: ArtifactDeliveryMode
	readonly exportFeedback: () => ExportedArtifactFeedback | null
	readonly resolveBatch: (input: {
		readonly artifactId: string
		readonly rootCommentIds: string[]
	}) => Effect.Effect<unknown, E>
}): Effect.Effect<ArtifactFeedbackDeliveryOutcome> => {
	const { artifactId, capability, mode, exportFeedback, resolveBatch } = input
	if (capability.kind === 'copy') {
		return copyArtifactFeedback(exportFeedback)
	}
	return Effect.gen(function* () {
		const feedback = yield* Effect.sync(exportFeedback)
		if (!feedback) {
			return failedOutcome(NO_FEEDBACK_TO_DELIVER)
		}
		const result = yield* Effect.promise(() =>
			executeBulkArtifactDelivery({
				capability,
				mode,
				feedback,
				// The capability already decides the intent the batch passes.
				dispatch: (_intent, markdown) => Effect.runPromise(dispatchSessionDelivery(capability, markdown)),
				confirm: (acceptance) => Effect.runPromise(confirmSessionDelivery(acceptance, MESSAGES)),
				resolveBatch: (rootCommentIds) =>
					Effect.runPromise(
						resolveBatch({ artifactId, rootCommentIds: [...rootCommentIds] }).pipe(Effect.asVoid),
					),
			}),
		)
		if (result.kind === 'failed') {
			return { result, error: COULD_NOT_DELIVER, recoveryRootIds: null }
		}
		if (result.kind === 'delivered-resolution-failed') {
			return { result, error: COULD_NOT_RESOLVE, recoveryRootIds: result.rootCommentIds }
		}
		return { result, error: null, recoveryRootIds: null }
	}).pipe(Effect.catchDefect(() => Effect.succeed(failedOutcome(COULD_NOT_DELIVER))))
}

// `resolveSentComments()`, once the consumer checked there are ids and nothing pending.
export const resolveSentArtifactComments = <E>(input: {
	readonly artifactId: string
	readonly recoveryRootIds: readonly string[]
	readonly resolveBatch: (input: {
		readonly artifactId: string
		readonly rootCommentIds: string[]
	}) => Effect.Effect<unknown, E>
}): Effect.Effect<ArtifactFeedbackDeliveryOutcome> => {
	const { artifactId, recoveryRootIds, resolveBatch } = input
	return resolveBatch({ artifactId, rootCommentIds: [...recoveryRootIds] }).pipe(
		Effect.as<ArtifactFeedbackDeliveryOutcome>({
			result: { kind: 'delivered-and-resolved' },
			error: null,
			recoveryRootIds: null,
		}),
		Effect.catch(() =>
			Effect.succeed<ArtifactFeedbackDeliveryOutcome>({
				result: { kind: 'delivered-resolution-failed', rootCommentIds: recoveryRootIds },
				error: COULD_NOT_RESOLVE,
				recoveryRootIds,
			}),
		),
		Effect.catchDefect(() =>
			Effect.succeed<ArtifactFeedbackDeliveryOutcome>({
				result: { kind: 'delivered-resolution-failed', rootCommentIds: recoveryRootIds },
				error: COULD_NOT_RESOLVE,
				recoveryRootIds,
			}),
		),
	)
}
