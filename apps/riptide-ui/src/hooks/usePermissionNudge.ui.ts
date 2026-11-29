import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Stream } from 'effect'

import { useBypassNudgeStore } from '@/hooks/stores/bypassNudgeStore'

import { NUDGE_THRESHOLD } from './usePermissionNudge'

// `usePermissionNudge(...)`, which read the dismissed set of the bypass-nudge store, as a Stream of whether this
// session's nudge was dismissed, and a pure `nudgeOpen` over that and the other inputs.
//   Subscription.make('nudge-dismissed', [sessionId], ([id]) => nudgeDismissedStream(id).pipe(Stream.map(toMessage)))
export const nudgeDismissedStream = (sessionId: string): Stream.Stream<boolean> =>
	zustandStream(useBypassNudgeStore, (state) => state.isNudgeDismissedForSession(sessionId))

export const readNudgeDismissed = (sessionId: string): boolean =>
	useBypassNudgeStore.getState().isNudgeDismissedForSession(sessionId)

export const approvedCount = (approvals: ReadonlyArray<{ readonly status: string }> | undefined): number =>
	approvals?.filter((approval) => approval.status === 'approved').length ?? 0

export const nudgeOpen = (input: {
	readonly approvals: ReadonlyArray<{ readonly status: string }> | undefined
	readonly silenced: boolean
	readonly permissionsMode: string
	readonly dismissed: boolean
}): boolean =>
	!input.silenced &&
	!input.dismissed &&
	input.permissionsMode === 'default' &&
	approvedCount(input.approvals) >= NUDGE_THRESHOLD

// `dismissNudge`, for a Command body.
export const dismissNudge = (sessionId: string): Effect.Effect<void> =>
	Effect.sync(() => {
		useBypassNudgeStore.getState().dismissNudgeForSession(sessionId)
	})
