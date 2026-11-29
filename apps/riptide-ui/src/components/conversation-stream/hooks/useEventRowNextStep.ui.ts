import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { Effect, Stream } from 'effect'

import { navigate } from '@/effect-ui/router.ui'
import {
	existingSessionForNextStepStream,
	siblingSessionIdOf,
} from '@/hooks/live-queries/useExistingSessionForNextStep.ui'

export interface EventRowNextStepInput {
	readonly event: ConversationEvent | null
	readonly taskId: string | null | undefined
	readonly sessionId: string
	readonly targetLabel: string | null | undefined
	readonly nextStepName: string | null | undefined
	readonly isAutoAdvanceEnabled: boolean
}

// `useEventRowNextStep(input)`, as the pieces its consumer needs:
//   1. `nextStepLookupOf(input)` gives the four primitives the sibling-session Subscription keys on.
//   2. `siblingSessionStream(lookup)` is the Subscription's Stream (schema: `Schema.NullOr(Schema.String)`).
//   3. `eventRowNextStepOf({ siblingSessionId, ... })` is the label, variant and disabled state, computed in `view`.
//   4. `handleProceedToNextStep(nextStepEventId, suggestion)` is: with a `siblingSessionId`, run
//      `navigateToSiblingSession(siblingSessionId)` in a Command; without one, the caller's `onProceedToNextStep`.
//   Subscription.make('sibling', [lookup.taskId, lookup.targetLabel, lookup.cutoffMs, lookup.excludeSessionId],
//     ([taskId, targetLabel, cutoffMs, excludeSessionId]) =>
//       siblingSessionStream({ taskId, targetLabel, cutoffMs, excludeSessionId }).pipe(Stream.map(ChangedSibling)))
export interface NextStepLookup {
	readonly taskId: string | null
	readonly targetLabel: string | null
	readonly cutoffMs: number | null
	readonly excludeSessionId: string | null
}

// The hook asked for a sibling only when the event carries a found next step; every argument is null otherwise.
export const nextStepLookupOf = (input: EventRowNextStepInput): NextStepLookup => {
	const hasNextStepSuggestion = input.event?.nextStepSuggestion?.extraction.type === 'next_step_found'
	if (!hasNextStepSuggestion) {
		return { taskId: null, targetLabel: null, cutoffMs: null, excludeSessionId: null }
	}
	return {
		taskId: input.taskId ?? null,
		targetLabel: input.targetLabel ?? null,
		cutoffMs: input.event?.createdAt.getTime() ?? null,
		excludeSessionId: input.sessionId,
	}
}

// `siblingSessionId`: the existing non-archived session for the suggested step, null while there is none.
export const siblingSessionStream = (lookup: NextStepLookup): Stream.Stream<string | null> =>
	existingSessionForNextStepStream(lookup).pipe(
		Stream.map((read) => siblingSessionIdOf(read.data, lookup.targetLabel)),
		Stream.changes,
	)

// The hook's return value, minus the handler.
export const eventRowNextStepOf = (input: {
	readonly siblingSessionId: string | null
	readonly nextStepName: string | null | undefined
	readonly isAutoAdvanceEnabled: boolean
}) => {
	const { siblingSessionId, nextStepName, isAutoAdvanceEnabled } = input
	const nextStepLabelOverride = siblingSessionId
		? nextStepName
			? `View ${nextStepName}`
			: undefined
		: isAutoAdvanceEnabled
			? 'Auto-advancing...'
			: undefined

	const nextStepVariant = siblingSessionId || isAutoAdvanceEnabled ? ('outline' as const) : undefined
	const nextStepDisabled = siblingSessionId ? false : isAutoAdvanceEnabled

	return { nextStepLabelOverride, nextStepVariant, nextStepDisabled }
}

// What `handleProceedToNextStep` did when a sibling session exists: a Command body.
export const navigateToSiblingSession = (siblingSessionId: string): Effect.Effect<void> =>
	navigate({ to: '/sessions/$sessionId', params: { sessionId: siblingSessionId } })
