import type { NextStepSuggestion } from '@humanlayer/db/zodschemas/next-step'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { SKILL_ID_TO_SLASH_COMMAND } from '@humanlayer/ui/constants/rpi-skills'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import type { Virtualizer } from '@tanstack/virtual-core'
import { Effect, Stream } from 'effect'

import type { VirtualStreamItem } from '@/components/conversation-stream/WiredConversationStream.ui'
import { navigate } from '@/effect-ui/router.ui'
import { useDismissedNextStepStore } from '@/hooks/stores/dismissedNextStepStore'
import { useFocusStore } from '@/hooks/stores/focusStore'

import type { SessionDetailSession } from './useSessionDetailData.ui'

type DraftSearch = (typeof import('@/routes/_app/sessions/draft').Route)['types']['fullSearchSchema']

interface Ref<T> {
	readonly current: T
}

// `useSessionNextStep(...)` as pure steps for `view`, Streams for the Subscriptions and Command bodies. The owner
// holds in its Model: `dismissedNextStepEventId: string | null`, `lastNextStepEventInViewport: boolean` and
// `oldestPendingApprovalInViewport: boolean` (both initially `false`, as the hook's state was), `siblingRead`
// (`opaque<LiveQueryRead<...>>()`, initial `noLiveQueryRead()`).
//   Subscription.make('dismissedNextStep', [lastNextStepEventId], ([id]) =>
//     dismissedNextStepEventIdStream(id).pipe(Stream.map(ChangedDismissed)))
//   Subscription.make('lastNextStepInViewport', [lastNextStepEventId], ([id]) =>
//     eventInViewportStream(virtualizerRef, scrollContainerRef, id).pipe(Stream.map(ChangedLastInViewport)))     // `@/hooks/useEventInViewport.ui`
//   Subscription.make('oldestApprovalInViewport', [oldestPendingApprovalEventId], ([id]) =>
//     eventInViewportStream(virtualizerRef, scrollContainerRef, id).pipe(Stream.map(ChangedOldestInViewport)))
//   Subscription.make('sibling', [taskId, targetLabel, cutoffMs, excludeSessionId], ...
//     existingSessionForNextStepStream({ ... }).pipe(...))                                                       // `@/hooks/live-queries/useExistingSessionForNextStep.ui`
// The smart session entry scroll is `@/hooks/useSmartSessionEntryScroll.ui` (`initSmartEntry`, `smartEntryReady`, ...);
// give it `scrollToPendingApprovalEvent` below. Then: `siblingSessionId = siblingSessionIdOf(siblingRead.data, targetLabel)`,
// `lastNextStepEventId = lastNextStepEventIdOf(nextStepEventIds)`, `oldestPendingApprovalEventId = oldestPendingApprovalEventIdOf(ids)`
// and `nextStepVisible = nextStepVisibleOf(...)`.

// Most recent next-step event ID (chronological order; last is most recent).
export const lastNextStepEventIdOf = (nextStepEventIds: ReadonlyArray<string>): string | null =>
	nextStepEventIds[nextStepEventIds.length - 1] ?? null

// Oldest pending approval is the first chronologically (events are sorted asc by created_at).
export const oldestPendingApprovalEventIdOf = (pendingApprovalEventIds: ReadonlyArray<string>): string | null =>
	pendingApprovalEventIds[0] ?? null

// Is the most-recent next-step event currently dismissed? Used by <NextStepIndicator dismissedEventId={...} />.
export const dismissedNextStepEventIdStream = (lastNextStepEventId: string | null): Stream.Stream<string | null> =>
	zustandStream(useDismissedNextStepStore, (state) =>
		lastNextStepEventId && state.dismissedEventIds.has(lastNextStepEventId) ? lastNextStepEventId : null,
	)

// The suggestion payload from the most-recent next-step event (for the hotkey two-step machine).
export const lastNextStepSuggestionOf = (
	events: ReadonlyArray<ConversationEvent>,
	lastNextStepEventId: string | null,
): ConversationEvent['nextStepSuggestion'] | null => {
	if (!lastNextStepEventId) {
		return null
	}
	const event = events.find((e) => e.id === lastNextStepEventId)
	return event?.nextStepSuggestion ?? null
}

// `dismissNextStep`: dismiss the floating indicator for the current latest next-step event.
export const dismissNextStepEffect = (lastNextStepEventId: string | null): Effect.Effect<void> =>
	Effect.sync(() => {
		if (lastNextStepEventId) {
			useDismissedNextStepStore.getState().dismiss(lastNextStepEventId)
		}
	})

// `scrollToNextStepEvent` and `scrollToPendingApprovalEvent` (the hook's two bodies were the same): scroll to and focus
// the event using the virtualizer. Uses the triple-rAF settle pattern to handle dynamic row measurement.
export const scrollToEventEffect = (input: {
	readonly eventId: string
	readonly virtualizerRef: Ref<Virtualizer<HTMLDivElement, Element> | null>
	readonly virtualItemsRef: Ref<VirtualStreamItem[] | null>
}): Effect.Effect<void> =>
	Effect.sync(() => {
		const { eventId } = input
		const v = input.virtualizerRef.current
		const items = input.virtualItemsRef.current
		if (!v || !items) {
			return
		}
		const idx = items.findIndex((it) => (it.type === 'event' || it.type === 'root') && it.event.id === eventId)
		if (idx < 0) {
			return
		}
		v.scrollToIndex(idx, { align: 'end' })
		useFocusStore.getState().setFocusedEventId(eventId, 'keyboard')
		requestAnimationFrame(() => {
			v.scrollToIndex(idx, { align: 'end' })
			requestAnimationFrame(() => v.scrollToIndex(idx, { align: 'end' }))
		})
	})

// `handleScrollToNextStep`.
export const scrollToNextStepEffect = (input: {
	readonly lastNextStepEventId: string | null
	readonly virtualizerRef: Ref<Virtualizer<HTMLDivElement, Element> | null>
	readonly virtualItemsRef: Ref<VirtualStreamItem[] | null>
}): Effect.Effect<void> =>
	Effect.suspend(() => {
		const { lastNextStepEventId } = input
		if (!lastNextStepEventId) {
			return Effect.void
		}
		return scrollToEventEffect({ ...input, eventId: lastNextStepEventId }).pipe(
			Effect.andThen(Effect.sync(() => useDismissedNextStepStore.getState().dismiss(lastNextStepEventId))),
		)
	})

// `handleScrollToPendingApproval`.
export const scrollToPendingApprovalEffect = (input: {
	readonly oldestPendingApprovalEventId: string | null
	readonly virtualizerRef: Ref<Virtualizer<HTMLDivElement, Element> | null>
	readonly virtualItemsRef: Ref<VirtualStreamItem[] | null>
}): Effect.Effect<void> => {
	const { oldestPendingApprovalEventId } = input
	if (!oldestPendingApprovalEventId) {
		return Effect.void
	}
	return scrollToEventEffect({ ...input, eventId: oldestPendingApprovalEventId })
}

// `handleRowProceedToNextStep(_eventId, suggestion)`: a Command body.
export const proceedToNextStepEffect = (input: {
	readonly session: SessionDetailSession | undefined
	readonly suggestion: NextStepSuggestion
	readonly lastNextStepEventId: string | null
}): Effect.Effect<void> =>
	Effect.suspend(() => {
		const { session, suggestion } = input
		if (suggestion.extraction.type !== 'next_step_found') {
			return Effect.void
		}

		const { nextStepType, suggestedDirectory } = suggestion.extraction

		const slashCommand = SKILL_ID_TO_SLASH_COMMAND[nextStepType]
		const workingDir = suggestedDirectory || session?.working_directory
		const search: DraftSearch = { slashCommand, updateTaskDir: true }
		if (session?.task_id) {
			search.taskId = session.task_id
		}
		if (workingDir) {
			search.workingDirectory = workingDir
		}
		if (session?.permissions_mode) {
			search.permissionsMode = session.permissions_mode
		}

		return dismissNextStepEffect(input.lastNextStepEventId).pipe(
			Effect.andThen(navigate({ to: '/sessions/draft', search })),
		)
	})

// `handleNavigateToSibling`: navigate to the existing sibling session instead of creating a draft.
export const navigateToSiblingEffect = (siblingSessionId: string | null): Effect.Effect<void> =>
	siblingSessionId ? navigate({ to: '/sessions/$sessionId', params: { sessionId: siblingSessionId } }) : Effect.void

// Whether the floating NextStepIndicator is visible: `useNextStepIndicatorVisible`'s rule over the in-viewport flag
// (`lastNextStepEventInViewport`), the dismissed id and whether the session is ready for input.
const nextStepIndicatorVisibleOf = (input: {
	readonly lastNextStepEventId: string | null
	readonly dismissedNextStepEventId: string | null
	readonly isReadyForInput: boolean
	readonly inViewport: boolean
}): boolean => {
	const { lastNextStepEventId } = input
	const isDismissed = !!lastNextStepEventId && input.dismissedNextStepEventId === lastNextStepEventId
	return !!lastNextStepEventId && input.isReadyForInput && !isDismissed && !input.inViewport
}

// `nextStepVisible`: mirrors the indicator's render gate so paddingEnd only applies when the bar would render visibly.
export const nextStepVisibleOf = (input: {
	readonly session: SessionDetailSession | undefined
	readonly lastNextStepEventId: string | null
	readonly dismissedNextStepEventId: string | null
	readonly lastNextStepEventInViewport: boolean
	readonly isAutoAdvanceEnabled: boolean
	readonly siblingSessionId: string | null
}): boolean => {
	const { session, isAutoAdvanceEnabled, siblingSessionId } = input
	const isRunning = session?.status === 'running' || session?.status === 'launching'
	const nextStepIndicatorVisible = nextStepIndicatorVisibleOf({
		lastNextStepEventId: input.lastNextStepEventId,
		dismissedNextStepEventId: input.dismissedNextStepEventId,
		isReadyForInput: session?.status === 'ready_for_input',
		inViewport: input.lastNextStepEventInViewport,
	})
	return (
		nextStepIndicatorVisible &&
		!isRunning &&
		(!isAutoAdvanceEnabled || (isAutoAdvanceEnabled && !siblingSessionId && session?.status === 'ready_for_input'))
	)
}
