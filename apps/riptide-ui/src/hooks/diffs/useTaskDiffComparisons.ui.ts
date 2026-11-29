import {
	getTaskDiffComparisons,
	type TaskDiffComparisons,
	type TaskDiffComparisonSelection,
} from './useTaskDiffComparisons'
import type { TaskDiffVersionsResult } from './useTaskDiffVersions'

// `useTaskDiffComparisons(files, versions, selection)` as the pure function the hook memoised. Call it in `view` or
// `update`. The hook file's other exports (`getMissingReviewVersionIds`, `withOmittedReasons`,
// `getTaskDiffAnchorComparison`) are plain functions: import them from there.
export const taskDiffComparisons = (
	files: Parameters<typeof getTaskDiffComparisons>[0],
	{ baselines, versions }: Pick<TaskDiffVersionsResult, 'baselines' | 'versions'>,
	{ comparison, reviewed, unmarked }: TaskDiffComparisonSelection,
): TaskDiffComparisons => getTaskDiffComparisons(files, { baselines, versions }, { comparison, reviewed, unmarked })
