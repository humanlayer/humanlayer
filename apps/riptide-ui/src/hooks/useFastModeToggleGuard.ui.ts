import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Stream } from 'effect'

import { useSettingsStore } from '@/hooks/stores/settingsStore'

// `useFastModeToggleGuard(commit)` as a stream, a decision and a Command. `pendingEnable` is the owner's Model field
// (`false` in `init`); `setPendingEnable` is a message that sets it.
//
// Keep `acknowledged` in the Model from the Subscription:
//   Subscription.make('fast-mode-guard', fastModeWarningAcknowledgedStream().pipe(Stream.map(Changed)))
// On a toggle, `decideFastModeToggle(model.acknowledged, next)`: `'warn'` sets `pendingEnable` to true, `'commit'`
// runs the owner's commit. On confirm, set `pendingEnable` to false and run `confirmFastModeToggle(dontAskAgain, commit)`.
export const fastModeWarningAcknowledgedStream = (): Stream.Stream<boolean> =>
	zustandStream(useSettingsStore, (state) => state.fastModeWarningAcknowledged)

export type FastModeToggleDecision = 'commit' | 'warn'

// Only the first enable is gated; disabling never is.
export const decideFastModeToggle = (acknowledged: boolean, next: boolean): FastModeToggleDecision =>
	next && !acknowledged ? 'warn' : 'commit'

// The hook's `confirm`: remember the choice, then enable. `commit` is the owner's commit Effect called with `true`.
export const confirmFastModeToggle = (dontAskAgain: boolean, commit: Effect.Effect<void>): Effect.Effect<void> =>
	Effect.sync(() => {
		if (dontAskAgain) {
			useSettingsStore.getState().acknowledgeFastModeWarning()
		}
	}).pipe(Effect.andThen(commit))
