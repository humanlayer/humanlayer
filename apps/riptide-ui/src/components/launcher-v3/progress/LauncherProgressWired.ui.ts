import type { Html } from '@effect/ui/html'

import type { LauncherV3Operations } from './LauncherProgress.shared'
import { LauncherProgress } from './LauncherProgress.ui'

// Narrow adapter from the injected launch-operation seam to the pure view: `steps` and `recovery` are data, and the three recovery clicks are the caller's messages (the seam's `onRetry`, `onSkip`, `onReset`). Returns null when there is nothing to show.
export const LauncherProgressWired = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly operations: Pick<LauncherV3Operations, 'steps' | 'recovery'>
		readonly onRetry: Msg
		readonly onSkip: Msg
		readonly onReset: Msg
	},
) =>
	LauncherProgress(h, {
		operations: input.operations.steps,
		recovery: input.operations.recovery,
		onRetry: input.onRetry,
		onSkip: input.onSkip,
		onReset: input.onReset,
	})
