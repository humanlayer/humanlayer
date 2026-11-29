import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Stream } from 'effect'

import {
	type DiffComparison,
	getTaskDiffComparison,
	type TaskDiffCollapsedMark,
	type TaskDiffReviewMark,
	type TaskDiffReviewMarkFile,
	taskDiffFileKey,
	useTaskDiffReviewMarksStore,
} from '@/hooks/stores/taskDiffReviewMarksStore'

import type { TaskDiffReviewedFile } from './useTaskDiffReviewedState'

// `useTaskDiffReviewedState(taskId, files)` as streams of the store's slices and Command bodies for its actions. The
// store is the hook's own (`useTaskDiffReviewMarksStore`), so there is one copy of the marks.
//   Subscription.make('task-diff-entries', [taskId], ([taskId]) =>
//     taskDiffReviewedEntriesStream(taskId).pipe(Stream.map((entries) => Message.ChangedEntries({ entries }))))
// The slices are held by reference, so the Model fields are `opaque<Record<string, TaskDiffReviewMark>>()` and so on.
const EMPTY_ENTRIES: Record<string, TaskDiffReviewMark> = {}
const EMPTY_COLLAPSED_ENTRIES: Record<string, TaskDiffCollapsedMark> = {}

const toMarkFile = (file: TaskDiffReviewedFile): TaskDiffReviewMarkFile => ({
	fileKey: taskDiffFileKey(file),
	versionId: file.versionId,
})

export const taskDiffReviewedEntriesStream = (
	taskId: string | null,
): Stream.Stream<Record<string, TaskDiffReviewMark>> =>
	zustandStream(useTaskDiffReviewMarksStore, (state) =>
		taskId ? (state.reviewedByTask[taskId] ?? EMPTY_ENTRIES) : EMPTY_ENTRIES,
	)

export const taskDiffUnmarkedEntriesStream = (
	taskId: string | null,
): Stream.Stream<Record<string, TaskDiffReviewMark>> =>
	zustandStream(useTaskDiffReviewMarksStore, (state) =>
		taskId ? (state.unmarkedByTask[taskId] ?? EMPTY_ENTRIES) : EMPTY_ENTRIES,
	)

export const taskDiffCollapsedEntriesStream = (
	taskId: string | null,
): Stream.Stream<Record<string, TaskDiffCollapsedMark>> =>
	zustandStream(useTaskDiffReviewMarksStore, (state) =>
		taskId ? (state.collapsedByTask[taskId] ?? EMPTY_COLLAPSED_ENTRIES) : EMPTY_COLLAPSED_ENTRIES,
	)

export const taskDiffComparisonStream = (taskId: string | null): Stream.Stream<DiffComparison> =>
	zustandStream(useTaskDiffReviewMarksStore, (state) => getTaskDiffComparison(state, taskId))

export const setTaskDiffComparison = (taskId: string | null, comparison: DiffComparison): Effect.Effect<void> =>
	Effect.sync(() => {
		if (taskId) {
			useTaskDiffReviewMarksStore.getState().setComparison(taskId, comparison)
		}
	})

export const setTaskDiffReviewed = (
	taskId: string | null,
	file: TaskDiffReviewedFile,
	reviewed: boolean,
): Effect.Effect<void> =>
	Effect.sync(() => {
		if (!taskId) {
			return
		}
		const store = useTaskDiffReviewMarksStore.getState()
		if (reviewed) {
			store.markReviewed(taskId, [toMarkFile(file)])
		} else {
			store.markUnreviewed(taskId, [toMarkFile(file)])
		}
	})

export const setTaskDiffCollapsed = (
	taskId: string | null,
	file: TaskDiffReviewedFile,
	collapsed: boolean,
): Effect.Effect<void> =>
	Effect.sync(() => {
		if (taskId) {
			useTaskDiffReviewMarksStore.getState().setCollapsed(taskId, [toMarkFile(file)], collapsed)
		}
	})

export const markAllTaskDiffReviewed = (
	taskId: string | null,
	files: readonly TaskDiffReviewedFile[],
): Effect.Effect<void> =>
	Effect.sync(() => {
		if (taskId) {
			useTaskDiffReviewMarksStore.getState().markReviewed(taskId, files.map(toMarkFile))
		}
	})

export const markAllTaskDiffUnreviewed = (
	taskId: string | null,
	files: readonly TaskDiffReviewedFile[],
): Effect.Effect<void> =>
	Effect.sync(() => {
		if (taskId) {
			useTaskDiffReviewMarksStore.getState().markUnreviewed(taskId, files.map(toMarkFile))
		}
	})

export const collapseAllTaskDiffFiles = (
	taskId: string | null,
	files: readonly TaskDiffReviewedFile[],
): Effect.Effect<void> =>
	Effect.sync(() => {
		if (taskId) {
			useTaskDiffReviewMarksStore.getState().setCollapsed(taskId, files.map(toMarkFile), true)
		}
	})

export const expandAllTaskDiffFiles = (
	taskId: string | null,
	files: readonly TaskDiffReviewedFile[],
): Effect.Effect<void> =>
	Effect.sync(() => {
		if (taskId) {
			useTaskDiffReviewMarksStore.getState().setCollapsed(taskId, files.map(toMarkFile), false)
		}
	})

// Forgets every review mark and expands every current file, generated ones included; keeps the comparison mode.
export const resetTaskDiffReview = (
	taskId: string | null,
	files: readonly TaskDiffReviewedFile[],
): Effect.Effect<void> =>
	Effect.sync(() => {
		if (!taskId) {
			return
		}
		const store = useTaskDiffReviewMarksStore.getState()
		store.resetReview(taskId)
		store.setCollapsed(taskId, files.map(toMarkFile), false)
	})
