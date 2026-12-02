import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import type { DiffReviewComparison } from '@humanlayer/ui/lib/diff-review/build-code-view-items'
import { createDiffHeaderNavigationTarget } from '@humanlayer/ui/lib/diff-review/build-diff-navigation-index'
import { projectDiffComments, type ProjectedDiffComments } from '@humanlayer/ui/lib/diff-review/project-diff-comments'
import { eq } from '@tanstack/db'
import { Effect, Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { useTaskDiffFocusStore } from '@/hooks/stores/taskDiffFocusStore'
import {
	type DiffComparison,
	taskDiffFileKey,
	type TaskDiffCollapsedMark,
	type TaskDiffReviewMark,
} from '@/hooks/stores/taskDiffReviewMarksStore'
import {
	type DiffReviewPlacement,
	type DiffReviewPresentation,
	type DiffReviewPresentationState,
	useTaskDiffReviewStore,
} from '@/hooks/stores/taskDiffReviewStore'
import type { TaskDiffVisibilityStore } from '@/hooks/stores/taskDiffVisibilityStore.ui'

import type { TaskDiffComment } from './useTaskDiffComments.ui'
import { taskDiffComparisons } from './useTaskDiffComparisons.ui'
import {
	type TaskDiffDeepLinkSearch,
	type TaskDiffDeepLinkTarget,
	useTaskDiffDeepLinkTarget,
} from './useTaskDiffDeepLinkTarget'
import type { TaskDiffFilesResult } from './useTaskDiffFiles.ui'
import { getTaskDiffReviewedIds } from './useTaskDiffFileVisibility.ui'
import {
	markAllTaskDiffReviewed,
	type TaskDiffReviewedFile,
	type TaskDiffReviewedState,
} from './useTaskDiffReviewedState.ui'
import type { TaskDiffVersionsResult } from './useTaskDiffVersions.ui'

// `useTaskDiffReviewModel(taskId, options)` as streams, one pure function and Effects. The hook composed other hooks; the page
// that owns the review keeps what each of them gives, in its Model, and derives the model in `view`:
//   task:            `taskDiffReviewTaskStream(taskId)`            (opaque, initial undefined)
//   files:           `taskDiffFilesResult(...)`                    (see `useTaskDiffFiles.ui`)
//   versions:        `taskDiffVersionsResult(...)`                 (see `useTaskDiffVersions.ui`)
//   reviewed state:  `taskDiffReviewedEntriesStream`, `taskDiffUnmarkedEntriesStream`, `taskDiffCollapsedEntriesStream` and
//                    `taskDiffComparisonStream` from `useTaskDiffReviewedState.ui`
//   comments:        `taskDiffComments(read, members)`             (see `useTaskDiffComments.ui`)
//   selection:       `taskDiffReviewSelectedFileStream(taskId)`, `taskDiffReviewPresentationStream(taskId)`,
//                    `taskDiffReviewPreferredPlacementStream()`, and `taskDiffVisibilityStream(store, (s) => s.dismissedDeepLinkFileId)`
// `taskDiffReviewModel(input)` then gives the hook's values other than its actions, plus the context the actions below take.
// The hook's `files` and `versions` arguments to `useTaskDiffComparisons` are the same two values, so there is one source of each.

export const taskDiffReviewTaskStream = (taskId: string | null | undefined) =>
	syncLiveQueryStream((q, { tasksCollection }) =>
		taskId ? q.from({ tasks: tasksCollection }).where(({ tasks }) => eq(tasks.id, taskId)) : undefined,
	).pipe(Stream.map((read) => read.data?.[0]))

export type TaskDiffReviewTask = NonNullable<Stream.Success<ReturnType<typeof taskDiffReviewTaskStream>>>

// `useTaskDiffReviewStore((state) => state.selectedFileByTask[taskId]) ?? null`.
export const taskDiffReviewSelectedFileStream = (taskId: string | null | undefined): Stream.Stream<string | null> =>
	zustandStream(useTaskDiffReviewStore, (state) => (taskId ? state.selectedFileByTask[taskId] : undefined)).pipe(
		Stream.map((fileId) => fileId ?? null),
	)

const NO_PRESENTATION: DiffReviewPresentationState = { active: null, fullscreenOrigin: null }

export const taskDiffReviewPresentationStream = (
	taskId: string | null | undefined,
): Stream.Stream<DiffReviewPresentationState> =>
	zustandStream(useTaskDiffReviewStore, (state) => (taskId ? state.presentationByTask[taskId] : undefined)).pipe(
		Stream.map((presentation) => presentation ?? NO_PRESENTATION),
	)

// The stored placement, before `allowPrimary` narrows it.
export const taskDiffReviewPreferredPlacementStream = (): Stream.Stream<DiffReviewPlacement> =>
	zustandStream(useTaskDiffReviewStore, (state) => state.preferredPlacement)

type ActionKey =
	| 'setComparison'
	| 'reviewActions'
	| 'selectFile'
	| 'openFile'
	| 'openIn'
	| 'openSidebar'
	| 'openFullscreen'
	| 'closeFullscreen'
	| 'closePrimary'
	| 'closeSidebar'
	| 'setPreferredPlacement'
	| 'setReviewed'
	| 'setCollapsed'
	| 'openFileInEditor'
	| 'copyFilePath'

export interface TaskDiffReviewModel {
	taskId: string
	organizationId: string
	resourceOwnerUserId: string
	files: TaskDiffFilesResult
	versions: TaskDiffVersionsResult
	/** The two bodies each current text file is compared across, per `comparison`. */
	comparisons: readonly DiffReviewComparison[]
	/** What each diff's left side is; saved per task. */
	comparison: DiffComparison
	setComparison: (comparison: DiffComparison) => void
	/** Files with a side too large to publish. */
	omittedFileIds: ReadonlySet<string>
	comments: ProjectedDiffComments
	commentsLoading: boolean
	mode: 'conversation' | 'diff'
	activePresentation: DiffReviewPresentation | null
	activePlacement: DiffReviewPlacement | null
	preferredPlacement: DiffReviewPlacement
	canOpenPrimary: boolean
	selectedFileId: string | null
	reviewedIds: ReadonlySet<string>
	collapsedIds: ReadonlySet<string>
	reviewedLines: number
	totalLines: number
	reviewActions: TaskDiffReviewedState['reviewActions']
	selectFile: (fileId: string) => void
	openFile: (fileId: string) => DiffReviewPlacement
	openIn: (placement: DiffReviewPlacement, fileId?: string) => void
	openSidebar: (fileId?: string) => void
	openFullscreen: () => void
	closeFullscreen: () => void
	closePrimary: () => void
	closeSidebar: () => void
	setPreferredPlacement: (placement: DiffReviewPlacement) => void
	setReviewed: (file: TaskDiffReviewedFile, reviewed: boolean) => void
	setCollapsed: (file: TaskDiffReviewedFile, collapsed: boolean) => void
	openFileInEditor?: (file: TaskDiffEditorFile) => void
	copyFilePath?: (file: TaskDiffEditorFile) => void
	deepLinkTarget: TaskDiffDeepLinkTarget | null
}

export interface TaskDiffEditorFile {
	readonly repoId: string
	readonly path: string
}

export interface UseTaskDiffReviewModelOptions {
	readonly allowPrimary?: boolean
	readonly openFileInEditor?: (file: TaskDiffEditorFile) => void
	/** Copies the path `openFileInEditor` would open. */
	readonly copyFilePath?: (file: TaskDiffEditorFile) => void
	readonly deepLinkSearch?: TaskDiffDeepLinkSearch | null
}

// The hook's `TaskDiffReviewModel` without its callbacks. They are the Effects below, and `setComparison`, `setReviewed`,
// `setCollapsed` and `reviewActions` are in `useTaskDiffReviewedState.ui` (`reviewActions.markAllReviewed` is
// `markAllTaskDiffReviewedInReview`).
export type TaskDiffReviewData = Omit<TaskDiffReviewModel, ActionKey>

export interface TaskDiffReviewModelInput {
	readonly taskId: string | null | undefined
	/** The hook's `allowPrimary` option (default `true`). */
	readonly allowPrimary?: boolean
	readonly deepLinkSearch?: TaskDiffDeepLinkSearch | null
	readonly task: TaskDiffReviewTask | undefined
	readonly files: TaskDiffFilesResult
	readonly versions: TaskDiffVersionsResult
	readonly comparison: DiffComparison
	readonly reviewedEntries: Readonly<Record<string, TaskDiffReviewMark>>
	readonly unmarkedEntries: Readonly<Record<string, TaskDiffReviewMark>>
	readonly collapsedEntries: Readonly<Record<string, TaskDiffCollapsedMark>>
	readonly comments: { readonly rows: readonly TaskDiffComment[]; readonly isLoading: boolean }
	readonly selectedFileId: string | null
	readonly presentation: DiffReviewPresentationState
	readonly storedPreferredPlacement: DiffReviewPlacement
	readonly dismissedDeepLinkFileId: string | null
	readonly visibilityStore: TaskDiffVisibilityStore
}

// What the actions below read of the state they run in: the hook's callbacks closed over it.
export interface TaskDiffReviewActionContext {
	readonly taskId: string | null | undefined
	readonly allowPrimary: boolean
	readonly files: TaskDiffFilesResult
	readonly selectedFileId: string | null
	readonly presentation: DiffReviewPresentationState
	readonly preferredPlacement: DiffReviewPlacement
	/** The deep link's requested file, before a dismissal. */
	readonly requestedFileId: string | null
	readonly visibilityStore: TaskDiffVisibilityStore
}

const requestedFileIdOf = (deepLinkTarget: TaskDiffDeepLinkTarget | null): string | null => {
	if (deepLinkTarget?.status === 'ready' || deepLinkTarget?.status === 'missing-file') {
		return deepLinkTarget.fileId
	}
	return deepLinkTarget?.requestedFileId ?? null
}

export const taskDiffReviewModel = (
	input: TaskDiffReviewModelInput,
): { readonly model: TaskDiffReviewData; readonly actionContext: TaskDiffReviewActionContext } => {
	const { taskId, task, files, versions, comments, presentation, selectedFileId, dismissedDeepLinkFileId } = input
	const allowPrimary = input.allowPrimary ?? true
	const deepLinkSearch = input.deepLinkSearch
	const activePlacement = presentation.active === 'fullscreen' ? null : presentation.active
	const preferredPlacement = allowPrimary ? input.storedPreferredPlacement : 'sidebar'
	const { comparisons, omittedFileIds } = taskDiffComparisons(files.rows, versions, {
		comparison: input.comparison,
		reviewed: input.reviewedEntries,
		unmarked: input.unmarkedEntries,
	})
	// Not a React hook: it is a pure function of its input that carries the name.
	const deepLinkTarget = useTaskDiffDeepLinkTarget({
		taskId: taskId ?? '',
		files,
		comments,
		diffFileId: deepLinkSearch?.diffFileId ?? null,
		diffCommentId: deepLinkSearch?.diffCommentId ?? null,
		diffPresentation: deepLinkSearch?.diffPresentation ?? null,
	})
	const projectedComments = projectDiffComments({ comments: comments.rows, files: files.rows, comparisons })
	const reviewedIds = getTaskDiffReviewedIds(files.rows, input.reviewedEntries)
	const collapsedIds = files.rows.reduce<Set<string>>((ids, file) => {
		const entry = input.collapsedEntries[taskDiffFileKey(file)]
		if (!file.versionId) {
			return ids
		}
		if (entry?.versionId === file.versionId ? entry.collapsed : file.generated && entry === undefined) {
			ids.add(file.id)
		}
		return ids
	}, new Set())
	const totalLines = files.rows.reduce((total, file) => total + file.additions + file.deletions, 0)
	const reviewedLines = files.rows.reduce(
		(total, file) => total + (reviewedIds.has(file.id) ? file.additions + file.deletions : 0),
		0,
	)

	const requestedFileId = requestedFileIdOf(deepLinkTarget)
	const activeRequestedFileId = requestedFileId === dismissedDeepLinkFileId ? null : requestedFileId
	// Dismissal must also stop mount appliers, not just change the derived selection.
	const activeDeepLinkTarget = requestedFileId && !activeRequestedFileId ? null : deepLinkTarget
	const fallbackFileId = files.rows.find((file) => file.id === selectedFileId)?.id ?? files.rows[0]?.id ?? null
	let effectiveSelectedFileId: string | null
	if (activeRequestedFileId) {
		effectiveSelectedFileId = files.rows.some((file) => file.id === activeRequestedFileId)
			? activeRequestedFileId
			: null
	} else {
		effectiveSelectedFileId = presentation.active !== null ? fallbackFileId : selectedFileId
	}

	return {
		model: {
			taskId: taskId ?? '',
			organizationId: task?.organization_id ?? '',
			resourceOwnerUserId: task?.resource_owner_user_id ?? '',
			files,
			versions,
			comparisons,
			comparison: input.comparison,
			omittedFileIds,
			comments: projectedComments,
			commentsLoading: comments.isLoading,
			mode: activePlacement === 'primary' ? 'diff' : 'conversation',
			activePresentation: presentation.active,
			activePlacement,
			preferredPlacement,
			canOpenPrimary: allowPrimary,
			selectedFileId: effectiveSelectedFileId,
			reviewedIds,
			collapsedIds,
			reviewedLines,
			totalLines,
			deepLinkTarget: activeDeepLinkTarget,
		},
		actionContext: {
			taskId,
			allowPrimary,
			files,
			selectedFileId,
			presentation,
			preferredPlacement,
			requestedFileId,
			visibilityStore: input.visibilityStore,
		},
	}
}

const fallbackSelectedFileId = ({ files, selectedFileId }: TaskDiffReviewActionContext) =>
	files.rows.find((file) => file.id === selectedFileId)?.id ?? files.rows[0]?.id ?? null

// `openIn(placement, fileId?)`.
export const openTaskDiffReviewIn = (
	context: TaskDiffReviewActionContext,
	placement: DiffReviewPlacement,
	fileId?: string,
): Effect.Effect<void> =>
	Effect.sync(() => {
		const { taskId } = context
		if (!taskId) {
			return
		}
		const nextPlacement = context.allowPrimary ? placement : 'sidebar'
		// An explicit open is navigation, even for the already-selected file.
		// Presentation-only opens must preserve the current line/range instead.
		if (fileId !== undefined) {
			useTaskDiffFocusStore.getState().setKeyboardFocus(taskId, createDiffHeaderNavigationTarget(fileId))
		}
		const review = useTaskDiffReviewStore.getState()
		review.setSelectedFile(taskId, fileId ?? fallbackSelectedFileId(context))
		review.setPresentation(taskId, { active: nextPlacement, fullscreenOrigin: null })
	})

// `selectFile(fileId)`.
export const selectTaskDiffReviewFile = (context: TaskDiffReviewActionContext, fileId: string): Effect.Effect<void> =>
	Effect.sync(() => {
		const { taskId, visibilityStore } = context
		if (!taskId) {
			return
		}
		visibilityStore.getState().clearReveal()
		visibilityStore.getState().dismissDeepLink(context.requestedFileId)
		useTaskDiffReviewStore.getState().setSelectedFile(taskId, fileId)
	})

// `openFile(fileId)`: a new user navigation. It succeeds with the placement it opened in.
export const openTaskDiffReviewFile = (
	context: TaskDiffReviewActionContext,
	fileId: string,
): Effect.Effect<DiffReviewPlacement> =>
	selectTaskDiffReviewFile(context, fileId).pipe(
		Effect.andThen(openTaskDiffReviewIn(context, context.preferredPlacement, fileId)),
		Effect.as(context.preferredPlacement),
	)

// `openSidebar(fileId?)`.
export const openTaskDiffReviewSidebar = (context: TaskDiffReviewActionContext, fileId?: string) =>
	openTaskDiffReviewIn(context, 'sidebar', fileId)

// `openFullscreen()`.
export const openTaskDiffReviewFullscreen = (context: TaskDiffReviewActionContext): Effect.Effect<void> =>
	Effect.sync(() => {
		const { taskId, presentation } = context
		if (!taskId) {
			return
		}
		const fullscreenOrigin = presentation.active === 'primary' ? 'primary' : 'sidebar'
		const review = useTaskDiffReviewStore.getState()
		review.setSelectedFile(taskId, fallbackSelectedFileId(context))
		review.setPresentation(taskId, { active: 'fullscreen', fullscreenOrigin })
	})

// `closeFullscreen()`.
export const closeTaskDiffReviewFullscreen = (context: TaskDiffReviewActionContext): Effect.Effect<void> =>
	Effect.sync(() => {
		const { taskId, presentation } = context
		if (!taskId || presentation.active !== 'fullscreen') {
			return
		}
		useTaskDiffReviewStore
			.getState()
			.setPresentation(taskId, { active: presentation.fullscreenOrigin ?? 'sidebar', fullscreenOrigin: null })
	})

const closePlacement = (context: TaskDiffReviewActionContext, placement: DiffReviewPlacement): Effect.Effect<void> =>
	Effect.sync(() => {
		const { taskId, presentation } = context
		const activePlacement = presentation.active === 'fullscreen' ? null : presentation.active
		if (taskId && activePlacement === placement) {
			useTaskDiffReviewStore.getState().setPresentation(taskId, { active: null, fullscreenOrigin: null })
		}
	})

// `closePrimary()`.
export const closeTaskDiffReviewPrimary = (context: TaskDiffReviewActionContext) => closePlacement(context, 'primary')

// `closeSidebar()`.
export const closeTaskDiffReviewSidebar = (context: TaskDiffReviewActionContext) => closePlacement(context, 'sidebar')

// `setPreferredPlacement(placement)`: primary is ignored where it is not allowed.
export const setTaskDiffReviewPreferredPlacement = (
	allowPrimary: boolean,
	placement: DiffReviewPlacement,
): Effect.Effect<void> =>
	Effect.sync(() => {
		if (placement === 'primary' && !allowPrimary) {
			return
		}
		useTaskDiffReviewStore.getState().setPreferredPlacement(placement)
	})

// `reviewActions.markAllReviewed()`: marks every file reviewed, and with "hide reviewed" on it also clears the reveal, the
// selection and the keyboard focus, so nothing stays on a file that just left the list.
export const markAllTaskDiffReviewedInReview = (context: TaskDiffReviewActionContext): Effect.Effect<void> =>
	markAllTaskDiffReviewed(context.taskId ?? null, context.files.rows).pipe(
		Effect.andThen(
			Effect.sync(() => {
				const { taskId, visibilityStore } = context
				if (!taskId || !visibilityStore.getState().hideReviewed) {
					return
				}
				visibilityStore.getState().clearReveal()
				useTaskDiffReviewStore.getState().setSelectedFile(taskId, null)
				useTaskDiffFocusStore.getState().clearFocus(taskId)
			}),
		),
	)
