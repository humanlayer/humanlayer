import { Subscription } from '@effect/ui'
import { Effect, Stream } from 'effect'

import type { TaskDiffDeepLinkTarget } from '@/hooks/diffs/useTaskDiffDeepLinkTarget'
import type { TaskDiffNavigationController } from '@/hooks/diffs/useTaskDiffNavigationController.ui'

// `useMountEffect(run)` in a component that drew nothing: `run` once when the Subscription starts. Its key is the
// component's `key`, so a new `key` runs it again, and the target it closes over is the one of that render.
const runOnce = (run: () => void): Stream.Stream<never> => Stream.fromEffect(Effect.sync(run)).pipe(Stream.drain)

// The port of `TaskDiffDeepLinkPresentationApplier`. Declare it in `subscriptions` while the component was drawn:
//   applyTaskDiffDeepLinkPresentation(key, target, onApply)
export const applyTaskDiffDeepLinkPresentation = (
	key: string,
	target: Exclude<TaskDiffDeepLinkTarget, { status: 'pending' }>,
	onApply: (target: Exclude<TaskDiffDeepLinkTarget, { status: 'pending' }>) => void,
) => Subscription.make('task-diff-deep-link-presentation', [key], () => runOnce(() => onApply(target)))

// The port of `TaskDiffDeepLinkFocusApplier`. The React caller keyed it
// `${presentation}:${fileId ?? ''}:${rootCommentId ?? ''}`: pass the same as `key`.
export const applyTaskDiffDeepLinkFocus = (
	key: string,
	target: Extract<TaskDiffDeepLinkTarget, { status: 'ready' }>,
	applyDeepLinkTarget: TaskDiffNavigationController['applyDeepLinkTarget'],
) => Subscription.make('task-diff-deep-link-focus', [key], () => runOnce(() => applyDeepLinkTarget(target)))
