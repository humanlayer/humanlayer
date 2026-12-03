import { Effect } from 'effect'

import { recordSendScrollDiagnostic } from '@/lib/send-scroll-diagnostics'

// `useAutoScrollOnNewEvents` as a step of the owner's `update`. The hook's refs become Model fields: keep an
// `AutoScrollState` in the Model (start it with `initAutoScroll`), and run `stepAutoScroll` whenever the visible
// item count or the growth baseline key changes (the hook's effect dependencies). `isAtBottom` is what
// `isAtBottomRef.current` held at that moment. Then run `runAutoScrollStep(step, jumpToBottom)` as the Command.
//
// Stateless as the hook was: each change re-evaluates the at-bottom signal, and a change of `growthBaselineKey`
// (compared by identity) resets the baseline without scrolling.
export interface AutoScrollState {
	readonly itemCount: number
	readonly growthBaselineKey: unknown
}

export interface AutoScrollInput {
	readonly itemCount: number
	readonly growthBaselineKey?: unknown
	readonly isAtBottom: boolean
}

export interface AutoScrollStep {
	readonly state: AutoScrollState
	readonly jump: boolean
	readonly diagnostic: Record<string, unknown> | null
}

export const initAutoScroll = (itemCount: number, growthBaselineKey?: unknown): AutoScrollState => ({
	itemCount,
	growthBaselineKey,
})

export const stepAutoScroll = (state: AutoScrollState, input: AutoScrollInput): AutoScrollStep => {
	const baselineReset = state.growthBaselineKey !== input.growthBaselineKey
	const grew = !baselineReset && input.itemCount > state.itemCount && input.isAtBottom
	return {
		state: { itemCount: input.itemCount, growthBaselineKey: input.growthBaselineKey },
		jump: grew,
		diagnostic:
			input.itemCount === state.itemCount
				? null
				: {
						previousItemCount: state.itemCount,
						itemCount: input.itemCount,
						isAtBottom: input.isAtBottom,
						willJumpToBottom: grew,
					},
	}
}

// The effect's body: the diagnostic first, then the jump.
export const runAutoScrollStep = (step: AutoScrollStep, jumpToBottom: Effect.Effect<void>): Effect.Effect<void> =>
	Effect.sync(() => {
		if (step.diagnostic) {
			recordSendScrollDiagnostic('visible_item_count_changed', step.diagnostic)
		}
	}).pipe(Effect.andThen(step.jump ? jumpToBottom : Effect.void))
