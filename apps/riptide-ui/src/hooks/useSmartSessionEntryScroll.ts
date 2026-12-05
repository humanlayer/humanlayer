import { Effect, Queue, Stream } from 'effect'

import type { SmartEntryTarget } from './selectSmartEntryTarget'
import { useExpansionStore } from './stores/expansionStore'

// `useSmartSessionEntryScroll` as three pieces for the owner of the session view.
//
// 1. Model: `SmartEntryState`, started with `initSmartEntry(sessionId)`. In `update`, run `armSmartEntry(state, sessionId)`
//    whenever the session id may have changed: it re-arms the one-shot guard on a new session, as the hook did.
// 2. Subscription, declared only while `smartEntryReady(state, gate)` holds (the hook's early returns). Key it on the
//    gate's primitives plus a number that changes with `events` (their count or a version): the hook's effect restarted
//    its frames on every dependency change.
//      Subscription.make('smartEntry', [sessionId, oldestPendingApprovalEventId, eventsVersion], () =>
//        smartEntryFrameStream.pipe(Stream.map(() => Message.ReachedSmartEntryFrame())))
// 3. On that message: `state = firedSmartEntry(state)`, `target = selectSmartEntryTarget(oldestId, events)` (imported from
//    ./selectSmartEntryTarget), and run `runSmartEntryTarget(target, { scrollToPendingApprovalEvent, jumpToBottom })`
//    as a Command. It is not tied to the Subscription: the hook's last frame was not cancelled once it had fired.
export interface SmartEntryState {
	readonly sessionId: string
	readonly scrolled: boolean
}

export interface SmartEntryGate {
	readonly hasEvents: boolean
	readonly isSessionReady: boolean
	readonly isSessionLoading: boolean
	readonly approvalsReady: boolean
}

export const initSmartEntry = (sessionId: string): SmartEntryState => ({ sessionId, scrolled: false })

export const armSmartEntry = (state: SmartEntryState, sessionId: string): SmartEntryState =>
	state.sessionId === sessionId ? state : initSmartEntry(sessionId)

export const smartEntryReady = (state: SmartEntryState, gate: SmartEntryGate): boolean =>
	!state.scrolled && gate.hasEvents && gate.isSessionReady && !gate.isSessionLoading && gate.approvalsReady

export const firedSmartEntry = (state: SmartEntryState): SmartEntryState => ({ ...state, scrolled: true })

// Two frames, so the selected session paints before the virtualizer performs entry scrolling. Emits once.
export const smartEntryFrameStream: Stream.Stream<void> = Stream.callback<void>((queue) =>
	Effect.acquireRelease(
		Effect.sync(() => {
			let secondFrame = 0
			const firstFrame = requestAnimationFrame(() => {
				secondFrame = requestAnimationFrame(() => {
					Queue.offerUnsafe(queue, undefined)
				})
			})
			return () => {
				cancelAnimationFrame(firstFrame)
				cancelAnimationFrame(secondFrame)
			}
		}),
		(cancel) => Effect.sync(cancel),
	),
)

const nextFrame = Effect.callback<void>((resume) => {
	const frame = requestAnimationFrame(() => resume(Effect.void))
	return Effect.sync(() => cancelAnimationFrame(frame))
})

// The frame callback's body: expand the parent sub-agent group first when the approval is nested, then scroll.
export const runSmartEntryTarget = (
	target: SmartEntryTarget,
	actions: { scrollToPendingApprovalEvent: (eventId: string) => void; jumpToBottom: () => void },
): Effect.Effect<void> => {
	if (target.kind === 'pending-approval') {
		const { eventId, parentToolUseId } = target
		if (parentToolUseId !== undefined) {
			return Effect.sync(() => useExpansionStore.getState().expand(parentToolUseId)).pipe(
				Effect.andThen(nextFrame),
				Effect.andThen(Effect.sync(() => actions.scrollToPendingApprovalEvent(eventId))),
			)
		}
		return Effect.sync(() => actions.scrollToPendingApprovalEvent(eventId))
	}
	return Effect.sync(() => actions.jumpToBottom())
}
