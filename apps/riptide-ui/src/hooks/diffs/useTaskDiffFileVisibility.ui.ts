import type { DiffFileSort } from '@humanlayer/ui/components/diff-review/diff-file-sort-toggle.ui'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, type Stream } from 'effect'

import { rankTaskDiffFilesByRecency } from '@/hooks/diffs/sort-task-diff-files'
import {
	type TaskDiffReviewMark,
	taskDiffFileKey,
	useTaskDiffReviewMarksStore,
} from '@/hooks/stores/taskDiffReviewMarksStore'
import { useTaskDiffReviewStore } from '@/hooks/stores/taskDiffReviewStore'
import type { TaskDiffVisibilityStore } from '@/hooks/stores/taskDiffVisibilityStore.ui'

import type { TaskDiffFilesResult } from './useTaskDiffFiles.ui'

/**
 * IDs of files whose current version is the one last marked reviewed. Marks are keyed by
 * `fileKey`, so a detected rename keeps its mark; a new version reopens the file.
 */
export function getTaskDiffReviewedIds(
	files: readonly { id: string; repoId: string; path: string; prevPath?: string; versionId?: string }[],
	reviewedEntries: Readonly<Record<string, TaskDiffReviewMark>>,
): ReadonlySet<string> {
	return files.reduce<Set<string>>((ids, file) => {
		if (file.versionId && reviewedEntries[taskDiffFileKey(file)]?.versionId === file.versionId) ids.add(file.id)
		return ids
	}, new Set())
}

export function getVisibleTaskDiffFiles<T extends { id: string }>(
	files: readonly T[],
	reviewedIds: ReadonlySet<string>,
	hideReviewed: boolean,
	revealedFileId: string | null,
): readonly T[] {
	if (!hideReviewed) return files
	return files.filter((file) => !reviewedIds.has(file.id) || file.id === revealedFileId)
}

export function getTaskDiffSelectionFallback<T extends { id: string }>(
	files: readonly T[],
	reviewedIds: ReadonlySet<string>,
	selectedFileId: string,
): string | null {
	const currentIndex = files.findIndex((file) => file.id === selectedFileId)
	const nextFile = files.slice(currentIndex + 1).find((file) => !reviewedIds.has(file.id))
	const previousFile = files
		.slice(0, currentIndex)
		.reverse()
		.find((file) => !reviewedIds.has(file.id))
	return nextFile?.id ?? previousFile?.id ?? null
}

// `useTaskDiffFileVisibility(requestedFileId)` as streams, one pure function and Effects. The pure helpers it used
// (`getTaskDiffReviewedIds`, `getVisibleTaskDiffFiles`, `getTaskDiffSelectionFallback`) live here.
//
// The page reads `taskId` and the visibility store from the task diff provider (`h.reads.taskDiff`) and its own props, and keeps:
//   files (`taskDiffFilesResult(...)`, see `useTaskDiffFiles.ui`), `reviewedEntries` (`taskDiffReviewedEntriesStream(taskId)`),
//   `selectedFileId` (`taskDiffSelectedFileStream(taskId)`), and from `taskDiffVisibilityStream(store, (s) => s.x)`:
//   `hideReviewed`, `fileSort`, `revealedFileId`, `dismissedDeepLinkFileId`.
// `taskDiffFileVisibility(...)` derives the hook's values from them in `view` or `update`. The actions are Command bodies:
// `setTaskDiffFileSortEffect`, `setTaskDiffHideReviewedEffect`, `revealTaskDiffFileEffect`, `clearTaskDiffRevealEffect` and
// `dismissTaskDiffDeepLinkEffect`. The hook's mount effect is `seedTaskDiffFileOrderEffect`: run it once, from the page's `init` Command.

// `useTaskDiffReviewMarksStore((state) => state.reviewedByTask[taskId])`. Hold it as `opaque<Record<string, TaskDiffReviewMark> | undefined>()`.
export const taskDiffReviewedEntriesStream = (
	taskId: string,
): Stream.Stream<Readonly<Record<string, TaskDiffReviewMark>> | undefined> =>
	zustandStream(useTaskDiffReviewMarksStore, (state) => state.reviewedByTask[taskId])

// `useTaskDiffReviewStore((state) => state.selectedFileByTask[taskId] ?? null)`.
export const taskDiffSelectedFileStream = (taskId: string): Stream.Stream<string | null> =>
	zustandStream(useTaskDiffReviewStore, (state) => state.selectedFileByTask[taskId] ?? null)

export interface TaskDiffFileVisibilityInput {
	readonly files: TaskDiffFilesResult
	readonly reviewedEntries: Readonly<Record<string, TaskDiffReviewMark>> | undefined
	readonly selectedFileId: string | null
	readonly hideReviewed: boolean
	readonly fileSort: DiffFileSort
	readonly revealedFileId: string | null
	readonly dismissedDeepLinkFileId: string | null
	// The hook's argument (`null` when none).
	readonly requestedFileId?: string | null | undefined
}

// The hook's returned values other than its actions.
export const taskDiffFileVisibility = (input: TaskDiffFileVisibilityInput) => {
	const { files, selectedFileId, hideReviewed, fileSort, revealedFileId, dismissedDeepLinkFileId } = input
	const requestedFileId = input.requestedFileId ?? null
	const reviewedIds = getTaskDiffReviewedIds(files.rows, input.reviewedEntries ?? {})
	const activeRequestedFileId = requestedFileId === dismissedDeepLinkFileId ? null : requestedFileId
	const visibleFiles = getVisibleTaskDiffFiles(
		files.rows,
		reviewedIds,
		hideReviewed,
		revealedFileId ?? activeRequestedFileId,
	)
	let selectedVisibleFileId: string | null
	if (activeRequestedFileId) {
		selectedVisibleFileId = files.rows.some((file) => file.id === activeRequestedFileId)
			? activeRequestedFileId
			: null
	} else {
		selectedVisibleFileId = visibleFiles.some((file) => file.id === selectedFileId)
			? selectedFileId
			: (visibleFiles[0]?.id ?? null)
	}
	return {
		files,
		visibleFiles,
		reviewedIds,
		selectedVisibleFileId,
		hideReviewed,
		fileSort,
		// Mapped once here: a surface that derived it again could show the tree in one order while the diff stack walked another.
		treeOrder: fileSort === 'recent' ? ('given' as const) : ('path' as const),
	}
}

// Take the recency order once, when the review opens, so a file the agent writes to again keeps its place.
export const seedTaskDiffFileOrderEffect = (
	store: TaskDiffVisibilityStore,
	files: TaskDiffFilesResult,
): Effect.Effect<void> =>
	Effect.sync(() => {
		const { fileSort: currentSort, fileOrderIds, setFileOrder } = store.getState()
		if (currentSort !== 'recent' || fileOrderIds.length > 0) {
			return
		}
		setFileOrder(rankTaskDiffFilesByRecency(files.rows).map((file) => file.id))
	})

// `setFileSort`: choosing the recency order reads it from the files as they stand at that moment, and it then holds.
export const setTaskDiffFileSortEffect = (input: {
	readonly store: TaskDiffVisibilityStore
	readonly files: TaskDiffFilesResult
	readonly fileSort: DiffFileSort
}): Effect.Effect<void> =>
	Effect.sync(() => {
		const { setFileSort, setFileOrder } = input.store.getState()
		setFileSort(input.fileSort)
		if (input.fileSort === 'recent') {
			setFileOrder(rankTaskDiffFilesByRecency(input.files.rows).map((file) => file.id))
		}
	})

// `setHideReviewed`: hiding reviewed files moves the selection off a reviewed file.
export const setTaskDiffHideReviewedEffect = (input: {
	readonly store: TaskDiffVisibilityStore
	readonly taskId: string
	readonly files: TaskDiffFilesResult
	readonly reviewedIds: ReadonlySet<string>
	readonly selectedFileId: string | null
	readonly hideReviewed: boolean
}): Effect.Effect<void> =>
	Effect.sync(() => {
		const { store, taskId, files, reviewedIds, selectedFileId, hideReviewed } = input
		store.getState().setHideReviewed(hideReviewed)
		if (!hideReviewed || !selectedFileId || !reviewedIds.has(selectedFileId)) {
			return
		}
		useTaskDiffReviewStore
			.getState()
			.setSelectedFile(taskId, getTaskDiffSelectionFallback(files.rows, reviewedIds, selectedFileId))
	})

export const revealTaskDiffFileEffect = (input: {
	readonly store: TaskDiffVisibilityStore
	readonly taskId: string
	readonly fileId: string
}): Effect.Effect<void> =>
	Effect.sync(() => {
		input.store.getState().revealFile(input.fileId)
		useTaskDiffReviewStore.getState().setSelectedFile(input.taskId, input.fileId)
	})

export const clearTaskDiffRevealEffect = (store: TaskDiffVisibilityStore): Effect.Effect<void> =>
	Effect.sync(() => {
		store.getState().clearReveal()
	})

export const dismissTaskDiffDeepLinkEffect = (
	store: TaskDiffVisibilityStore,
	fileId: string | null,
): Effect.Effect<void> =>
	Effect.sync(() => {
		store.getState().dismissDeepLink(fileId)
	})
