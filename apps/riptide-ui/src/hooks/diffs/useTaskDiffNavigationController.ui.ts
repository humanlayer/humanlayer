import type {
	CodeViewStackComparison,
	CodeViewStackFile,
	CodeViewStackHandle,
	DiffPointerTargetOptions,
	DiffSelectedLineRange,
} from '@humanlayer/ui/components/diff-review/code-view-stack.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { buildCodeViewItems } from '@humanlayer/ui/lib/diff-review/build-code-view-items'
import {
	buildDiffNavigationIndex,
	createDiffHeaderNavigationTarget,
	createDiffLineNavigationTarget,
	type DiffNavigationTarget,
} from '@humanlayer/ui/lib/diff-review/build-diff-navigation-index'
import { extendDiffKeyboardRange, startDiffKeyboardRange } from '@humanlayer/ui/lib/diff-review/diff-keyboard-range'
import {
	getDiffThreadScrollTarget,
	type ProjectedDiffThread,
} from '@humanlayer/ui/lib/diff-review/project-diff-comments'
import { Effect, Schema, Stream } from 'effect'

import { appHotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { FOCUSED_AREAS } from '@/hooks/stores/focus-areas'
import { useTaskDiffFocusStore } from '@/hooks/stores/taskDiffFocusStore'
import {
	type DiffReviewPlacement,
	type DiffReviewPresentation,
	useTaskDiffReviewStore,
} from '@/hooks/stores/taskDiffReviewStore'

import { withOmittedReasons } from './useTaskDiffComparisons.ui'
import type { TaskDiffDeepLinkTarget } from './useTaskDiffDeepLinkTarget'

export const INLINE_REVIEW_HOTKEY_SCOPES = [
	HOTKEY_SCOPES.SESSION_DETAIL,
	HOTKEY_SCOPES.SESSION_DIFF_REVIEW,
	HOTKEY_SCOPES.TASK_DETAIL,
]

export const POINTER_TAKEOVER_DISTANCE = 5

export function shouldIgnoreReviewCommand(event: KeyboardEvent): boolean {
	const target = event.target
	if (!(target instanceof Element)) return false
	if (target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return true
	const dialog = target.closest('[role="dialog"], [role="alertdialog"]')
	return dialog !== null && !dialog.hasAttribute('data-diff-review-root')
}

export function scrollToTarget(
	handle: CodeViewStackHandle | null,
	target: DiffNavigationTarget,
	direction?: 1 | -1,
): void {
	if (target.kind === 'line') {
		handle?.scrollTo(
			{
				type: 'line',
				id: target.fileId,
				lineNumber: target.lineNumber,
				side: target.side,
				align: 'nearest',
				behavior: 'instant',
			},
			direction,
		)
		return
	}
	handle?.scrollTo({ type: 'item', id: target.fileId, align: 'start', behavior: 'instant' })
}

export function createDeepLinkFocusTarget(
	fileId: string,
	scrollTarget: Extract<TaskDiffDeepLinkTarget, { status: 'ready' }>['scrollTarget'],
): DiffNavigationTarget {
	return scrollTarget?.type === 'line'
		? createDiffLineNavigationTarget(fileId, scrollTarget.lineNumber, scrollTarget.side ?? 'additions')
		: createDiffHeaderNavigationTarget(fileId)
}

export interface TaskDiffNavigationController {
	setCodeViewHandle: (handle: CodeViewStackHandle | null) => void
	navigateToFile: (fileId: string) => void
	navigateToThread: (thread: ProjectedDiffThread) => void
	applyDeepLinkTarget: (target: Extract<TaskDiffDeepLinkTarget, { status: 'ready' }>) => void
	onPointerMove: (event: { clientX: number; clientY: number; target?: EventTarget | null }) => void
	onPointerTarget: (target: DiffNavigationTarget, options?: DiffPointerTargetOptions) => void
	onPointerRangeChange: (fileId: string, range: DiffSelectedLineRange | null) => void
	onPointerReviewAction: () => void
	onReviewedChange: (file: CodeViewStackFile, reviewed: boolean) => void
}

export interface TaskDiffNavigationModel {
	taskId: string
	files: { rows: readonly CodeViewStackFile[] }
	comparisons: readonly CodeViewStackComparison[]
	omittedFileIds: ReadonlySet<string>
	collapsedIds: ReadonlySet<string>
	selectedFileId: string | null
	activePresentation: DiffReviewPresentation | null
	activePlacement: DiffReviewPlacement | null
	selectFile: (fileId: string) => void
	setReviewed: (file: CodeViewStackFile, reviewed: boolean) => void
	setCollapsed: (file: CodeViewStackFile, collapsed: boolean) => void
	openFullscreen: () => void
	closeFullscreen: () => void
	closePrimary: () => void
	closeSidebar: () => void
	openFileInEditor?: (file: { repoId: string; path: string }) => void
}

// `useTaskDiffNavigationController(model, diffStyle, requestedFileId, options)` as pieces. The hook's refs become one
// object the page makes in `init` (`createTaskDiffNavigationRefs()`, held as `TaskDiffNavigationRefsSchema`); its
// callbacks become Effects that take a `TaskDiffNavigationInput` built in the page's `update`/`view`:
//   refs, model (the same `TaskDiffNavigationModel`: its callbacks are the page's store writes and Commands), `visibleFiles`
//   and `reviewedIds` and `hideReviewed` from `taskDiffFileVisibility(...)`, `navigationIndex` from
//   `taskDiffNavigationIndex(...)`, and `revealFile` (`revealTaskDiffFileEffect(...)` of `useTaskDiffFileVisibility.ui`).
//
//   hotkeys: Subscription.make('task-diff-review-hotkeys', [enabled, navigationEnabled, isFullscreen, placement],
//              ([enabled, navigationEnabled, isFullscreen, placement]) =>
//                taskDiffReviewHotkeyStream({ enabled, navigationEnabled, isFullscreen, placement }).pipe(
//                  Stream.map((request) => Message.RequestedTaskDiffReview({ request }))))
//            where `taskDiffReviewControllerState(model, options)` gives `enabled`, `navigationEnabled`, `isFullscreen`.
//   update:  on a request, run `runTaskDiffReviewRequest(request, input)`.
//   the diff stack's `ref`: `setTaskDiffCodeViewHandle(input, handle)` from its mount (and with `null` when it unmounts).
//   the rest of the returned callbacks are the Effects below, one per name, with the hook's arguments after `input`.

export interface TaskDiffNavigationRefs {
	handle: CodeViewStackHandle | null
	// Mount restoration is a fallback; a newer command owns scroll positioning.
	mountRestoreFrame: number | null
}

export const createTaskDiffNavigationRefs = (): TaskDiffNavigationRefs => ({ handle: null, mountRestoreFrame: null })

export const TaskDiffNavigationRefsSchema = opaque<TaskDiffNavigationRefs>()

export interface TaskDiffNavigationControllerOptions {
	readonly isFullscreen?: boolean | undefined
	readonly navigationEnabled?: boolean | undefined
}

// The values the hook derived from `model` and `options` before registering hotkeys.
export const taskDiffReviewControllerState = (
	model: Pick<TaskDiffNavigationModel, 'activePresentation' | 'activePlacement'>,
	options: TaskDiffNavigationControllerOptions = {},
) => {
	const isFullscreen = options.isFullscreen === true
	const enabled = isFullscreen
		? model.activePresentation === 'fullscreen'
		: model.activePresentation !== null && model.activePresentation !== 'fullscreen'
	const navigationEnabled = enabled && (options.navigationEnabled ?? true)
	return { isFullscreen, enabled, navigationEnabled }
}

type NavigationIndex = ReturnType<typeof buildDiffNavigationIndex>

// The hook's `navigationIndex` memo.
export const taskDiffNavigationIndex = (input: {
	readonly visibleFiles: readonly CodeViewStackFile[]
	readonly model: Pick<TaskDiffNavigationModel, 'omittedFileIds' | 'comparisons' | 'collapsedIds'>
	readonly diffStyle: 'unified' | 'split'
}): NavigationIndex => {
	const items = buildCodeViewItems(
		withOmittedReasons(input.visibleFiles, input.model.omittedFileIds),
		input.model.comparisons,
		input.model.collapsedIds,
	)
	const binaryFileIds = new Set<string>()
	for (const file of input.visibleFiles) {
		if (file.binary) {
			binaryFileIds.add(file.id)
		}
	}
	return buildDiffNavigationIndex(items, input.diffStyle, binaryFileIds)
}

export interface TaskDiffNavigationInput {
	readonly refs: TaskDiffNavigationRefs
	readonly model: TaskDiffNavigationModel
	readonly navigationIndex: NavigationIndex
	readonly visibleFiles: readonly CodeViewStackFile[]
	readonly reviewedIds: ReadonlySet<string>
	readonly hideReviewed: boolean
	readonly revealFile: (fileId: string) => Effect.Effect<void>
	readonly options?: TaskDiffNavigationControllerOptions | undefined
}

const cancelMountRestore = (refs: TaskDiffNavigationRefs): void => {
	if (refs.mountRestoreFrame === null) {
		return
	}
	cancelAnimationFrame(refs.mountRestoreFrame)
	refs.mountRestoreFrame = null
}

const focusTargetNow = (input: TaskDiffNavigationInput, target: DiffNavigationTarget, direction?: 1 | -1): void => {
	const { refs, model } = input
	cancelMountRestore(refs)
	useTaskDiffFocusStore.getState().setKeyboardFocus(model.taskId, target)
	model.selectFile(target.fileId)
	scrollToTarget(refs.handle, target, direction)
}

const scrollToHeaderNextFrame = (refs: TaskDiffNavigationRefs, target: DiffNavigationTarget): void => {
	requestAnimationFrame(() => scrollToTarget(refs.handle, target))
}

const currentTarget = (taskId: string): DiffNavigationTarget | null =>
	useTaskDiffFocusStore.getState().byTask[taskId]?.target ?? null

export const taskDiffFocusTarget = (
	input: TaskDiffNavigationInput,
	target: DiffNavigationTarget,
	direction?: 1 | -1,
): Effect.Effect<void> => Effect.sync(() => focusTargetNow(input, target, direction))

// The hook's `move`: j / k.
export const moveTaskDiffFocus = (input: TaskDiffNavigationInput, direction: 1 | -1): Effect.Effect<void> =>
	Effect.sync(() => {
		const target = input.navigationIndex.move(currentTarget(input.model.taskId), direction)
		if (target) {
			focusTargetNow(input, target, direction)
		}
	})

// The hook's `moveFile`: n / p.
export const moveTaskDiffFocusFile = (input: TaskDiffNavigationInput, direction: 1 | -1): Effect.Effect<void> =>
	Effect.sync(() => {
		const target = input.navigationIndex.moveFile(currentTarget(input.model.taskId), direction)
		if (target) {
			focusTargetNow(input, target)
		}
	})

// The hook's `extendRange`: shift+j / shift+k.
export const extendTaskDiffRange = (input: TaskDiffNavigationInput, direction: 1 | -1): Effect.Effect<void> =>
	Effect.sync(() => {
		const { refs, model, navigationIndex } = input
		cancelMountRestore(refs)
		const store = useTaskDiffFocusStore.getState()
		const entry = store.byTask[model.taskId]
		let range = entry?.range ?? null
		if (!range) {
			const current = entry?.target
			const seed =
				current?.kind === 'line' ? current : navigationIndex.targets.find((target) => target.kind === 'line')
			if (!seed || seed.kind !== 'line') {
				return
			}
			range = startDiffKeyboardRange(seed)
		}
		const nextRange = extendDiffKeyboardRange(range, navigationIndex.linesForFile(range.head.fileId), direction)
		store.setKeyboardRange(model.taskId, nextRange)
		model.selectFile(nextRange.head.fileId)
		refs.handle?.scrollTo({
			type: 'range',
			id: nextRange.anchor.fileId,
			range: {
				start: nextRange.anchor.lineNumber,
				side: nextRange.anchor.side,
				end: nextRange.head.lineNumber,
				endSide: nextRange.head.side,
			},
			align: 'nearest',
			behavior: 'instant',
		})
	})

// The hook's `onReviewedChange`.
export const changeTaskDiffReviewed = (
	input: TaskDiffNavigationInput,
	file: CodeViewStackFile,
	reviewed: boolean,
): Effect.Effect<void> =>
	Effect.sync(() => {
		const { refs, model, visibleFiles, hideReviewed } = input
		cancelMountRestore(refs)
		const visibleIndex = visibleFiles.findIndex((candidate) => candidate.id === file.id)
		const fallback = visibleFiles[visibleIndex + 1] ?? visibleFiles[visibleIndex - 1]
		model.setReviewed(file, reviewed)
		const store = useTaskDiffFocusStore.getState()
		if (!reviewed || !hideReviewed) {
			const header = createDiffHeaderNavigationTarget(file.id)
			store.setKeyboardFocus(model.taskId, header)
			scrollToHeaderNextFrame(refs, header)
			return
		}
		if (!fallback) {
			store.clearFocus(model.taskId)
			refs.handle?.clearSelectedLines()
			return
		}
		const header = createDiffHeaderNavigationTarget(fallback.id)
		store.setKeyboardFocus(model.taskId, header)
		scrollToHeaderNextFrame(refs, header)
	})

// The hook's `updateFocusedFile`: h / l / v.
export const updateTaskDiffFocusedFile = (
	input: TaskDiffNavigationInput,
	action: 'collapse' | 'expand' | 'reviewed',
): Effect.Effect<void> =>
	Effect.suspend(() => {
		const { refs, model, reviewedIds } = input
		cancelMountRestore(refs)
		const target = useTaskDiffFocusStore.getState().byTask[model.taskId]?.target
		if (!target) {
			return Effect.void
		}
		const file = model.files.rows.find((candidate) => candidate.id === target.fileId)
		if (!file) {
			return Effect.void
		}
		if (action === 'reviewed') {
			return changeTaskDiffReviewed(input, file, !reviewedIds.has(file.id))
		}
		return Effect.sync(() => {
			model.setCollapsed(file, action === 'collapse')
			if (action === 'expand') {
				scrollToTarget(refs.handle, target)
				return
			}
			const header = createDiffHeaderNavigationTarget(file.id)
			useTaskDiffFocusStore.getState().setKeyboardFocus(model.taskId, header)
			scrollToHeaderNextFrame(refs, header)
		})
	})

// The hook's `escape`.
export const escapeTaskDiffReview = (input: TaskDiffNavigationInput): Effect.Effect<void> =>
	Effect.sync(() => {
		const { refs, model, options } = input
		cancelMountRestore(refs)
		// Tree/comments ownership must not let a stale editor selection absorb the fullscreen close command.
		if (options?.isFullscreen && options.navigationEnabled === false) {
			model.closeFullscreen()
			return
		}
		if (refs.handle?.dismissCommentComposer()) {
			return
		}
		const store = useTaskDiffFocusStore.getState()
		const entry = store.byTask[model.taskId]
		if (entry?.range && entry.range.anchor.id !== entry.range.head.id) {
			store.clearRange(model.taskId)
			return
		}
		if (entry?.target) {
			store.clearFocus(model.taskId)
			refs.handle?.clearSelectedLines()
			return
		}
		if (model.activePresentation === 'fullscreen') {
			model.closeFullscreen()
		} else if (model.activePlacement === 'primary') {
			model.closePrimary()
		} else if (model.activePlacement === 'sidebar') {
			model.closeSidebar()
		}
	})

// The hook's `openFocusedFile`: o.
export const openTaskDiffFocusedFile = (input: TaskDiffNavigationInput): Effect.Effect<void> =>
	Effect.sync(() => {
		const { refs, model } = input
		cancelMountRestore(refs)
		const target = useTaskDiffFocusStore.getState().byTask[model.taskId]?.target
		if (!target || !model.openFileInEditor) {
			return
		}
		const file = model.files.rows.find((candidate) => candidate.id === target.fileId)
		if (file) {
			model.openFileInEditor(file)
		}
	})

// The hook's `openCommentComposer`: c.
export const openTaskDiffCommentComposer = (input: TaskDiffNavigationInput): Effect.Effect<void> =>
	Effect.sync(() => {
		cancelMountRestore(input.refs)
		input.refs.handle?.openCommentComposer()
	})

// g>g.
export const jumpTaskDiffToTop = (input: TaskDiffNavigationInput): Effect.Effect<void> =>
	Effect.sync(() => {
		const target = input.navigationIndex.targets[0]
		if (target) {
			focusTargetNow(input, target)
		}
	})

// shift+g.
export const jumpTaskDiffToBottom = (input: TaskDiffNavigationInput): Effect.Effect<void> =>
	Effect.sync(() => {
		const target = input.navigationIndex.targets.at(-1)
		if (target) {
			focusTargetNow(input, target)
		}
	})

// f.
export const toggleTaskDiffFullscreen = (input: TaskDiffNavigationInput): Effect.Effect<void> =>
	Effect.sync(() => {
		cancelMountRestore(input.refs)
		if (input.model.activePresentation === 'fullscreen') {
			input.model.closeFullscreen()
		} else {
			input.model.openFullscreen()
		}
	})

// The hook's `onPointerMove`.
export const movePointerOverTaskDiff = (
	input: Pick<TaskDiffNavigationInput, 'model'>,
	event: { clientX: number; clientY: number; target?: EventTarget | null },
): Effect.Effect<void> =>
	Effect.sync(() => {
		const { taskId } = input.model
		if (event.target instanceof Element && event.target.closest('[data-diff-hotkey-footer]')) {
			return
		}
		const next = { x: event.clientX, y: event.clientY }
		const store = useTaskDiffFocusStore.getState()
		const entry = store.byTask[taskId]
		if (entry?.source !== 'keyboard') {
			return
		}
		if (!entry.pointerSnapshot) {
			store.establishKeyboardPointerBaseline(taskId, next)
			return
		}
		const distance = Math.hypot(next.x - entry.pointerSnapshot.x, next.y - entry.pointerSnapshot.y)
		if (distance > POINTER_TAKEOVER_DISTANCE) {
			store.setPointerOwnership(taskId)
		}
	})

// The hook's `onPointerTarget`.
export const targetTaskDiffWithPointer = (
	input: Pick<TaskDiffNavigationInput, 'model'>,
	target: DiffNavigationTarget,
	options?: DiffPointerTargetOptions,
): Effect.Effect<void> =>
	Effect.sync(() => {
		const { model } = input
		const store = useTaskDiffFocusStore.getState()
		const entry = store.byTask[model.taskId]
		if (!options?.immediate && (entry?.source === 'keyboard' || entry?.range)) {
			return
		}
		if (target.kind === 'line' && options?.immediate) {
			const anchor = options.extendRange
				? (entry?.range?.anchor ?? (entry?.target?.kind === 'line' ? entry.target : target))
				: target
			store.setPointerRange(
				model.taskId,
				anchor.fileId === target.fileId ? { anchor, head: target } : startDiffKeyboardRange(target),
			)
		} else {
			store.setPointerFocus(model.taskId, target)
		}
		model.selectFile(target.fileId)
	})

// The hook's `onPointerReviewAction`.
export const takeTaskDiffPointerOwnership = (input: Pick<TaskDiffNavigationInput, 'model'>): Effect.Effect<void> =>
	Effect.sync(() => {
		useTaskDiffFocusStore.getState().setPointerOwnership(input.model.taskId)
	})

// The hook's `onPointerRangeChange`.
export const changeTaskDiffPointerRange = (
	input: Pick<TaskDiffNavigationInput, 'model'>,
	fileId: string,
	range: DiffSelectedLineRange | null,
): Effect.Effect<void> =>
	Effect.sync(() => {
		const { model } = input
		const store = useTaskDiffFocusStore.getState()
		if (!range || !range.side) {
			store.setPointerFocus(model.taskId, null)
			return
		}
		const anchor = createDiffLineNavigationTarget(fileId, range.start, range.side)
		const headSide = range.endSide ?? range.side
		const head = createDiffLineNavigationTarget(fileId, range.end, headSide)
		store.setPointerRange(model.taskId, { anchor, head })
		model.selectFile(fileId)
	})

// The hook's `navigateToFile`: a defect when the diff stack has not mounted, as the hook threw.
export const navigateToTaskDiffFile = (input: TaskDiffNavigationInput, fileId: string): Effect.Effect<void> =>
	Effect.gen(function* () {
		const { refs, model } = input
		cancelMountRestore(refs)
		const handle = refs.handle
		if (!handle) {
			return yield* Effect.die(new Error('Cannot navigate to a diff file before CodeViewStack mounts'))
		}
		yield* input.revealFile(fileId)
		useTaskDiffFocusStore.getState().setKeyboardFocus(model.taskId, createDiffHeaderNavigationTarget(fileId))
		model.selectFile(fileId)
		handle.scrollTo({ type: 'item', id: fileId, align: 'start', behavior: 'instant' })
	})

// The hook's `navigateToThread`.
export const navigateToTaskDiffThread = (
	input: TaskDiffNavigationInput,
	thread: ProjectedDiffThread,
): Effect.Effect<void> =>
	Effect.gen(function* () {
		const { refs, model } = input
		cancelMountRestore(refs)
		const placement = thread.placement
		if ('fileId' in placement) {
			const file = model.files.rows.find((candidate) => candidate.id === placement.fileId)
			if (file) {
				model.setCollapsed(file, false)
				yield* input.revealFile(file.id)
			}
		}
		refs.handle?.focusComment({
			rootCommentId: thread.root.id,
			scrollTarget: getDiffThreadScrollTarget(thread),
		})
	})

// The hook's `applyDeepLinkTarget`.
export const applyTaskDiffDeepLinkTarget = (
	input: TaskDiffNavigationInput,
	target: Extract<TaskDiffDeepLinkTarget, { status: 'ready' }>,
): Effect.Effect<void> =>
	Effect.gen(function* () {
		const { refs, model } = input
		cancelMountRestore(refs)
		if (target.fileId) {
			const file = model.files.rows.find((candidate) => candidate.id === target.fileId)
			if (file) {
				model.setCollapsed(file, false)
				yield* input.revealFile(file.id)
				const deepLinkFocusTarget = createDeepLinkFocusTarget(file.id, target.scrollTarget)
				useTaskDiffFocusStore.getState().setKeyboardFocus(model.taskId, deepLinkFocusTarget)
			}
		}
		if (target.rootCommentId && target.scrollTarget) {
			refs.handle?.focusComment({ rootCommentId: target.rootCommentId, scrollTarget: target.scrollTarget })
		} else if (target.scrollTarget) {
			refs.handle?.scrollTo(target.scrollTarget)
		}
	})

// The hook's `setCodeViewHandle`: the diff stack's `ref` callback. Call it with the handle once the stack mounts and with `null` when it goes.
export const setTaskDiffCodeViewHandle = (
	input: Pick<TaskDiffNavigationInput, 'refs' | 'model'>,
	handle: CodeViewStackHandle | null,
): Effect.Effect<void> =>
	Effect.sync(() => {
		const { refs, model } = input
		cancelMountRestore(refs)
		refs.handle = handle
		if (!handle) {
			return
		}
		refs.mountRestoreFrame = requestAnimationFrame(() => {
			if (refs.handle !== handle) {
				return
			}
			refs.mountRestoreFrame = null
			// State can change between ref attachment and the first layout frame.
			const target = useTaskDiffFocusStore.getState().byTask[model.taskId]?.target
			if (target) {
				scrollToTarget(handle, target)
				return
			}
			const selectedFileId = useTaskDiffReviewStore.getState().selectedFileByTask[model.taskId]
			if (selectedFileId) {
				handle.scrollTo({ type: 'item', id: selectedFileId, align: 'start', behavior: 'instant' })
			}
		})
	})

export const TaskDiffReviewRequest = Schema.Literals([
	'moveNext',
	'movePrevious',
	'extendRangeNext',
	'extendRangePrevious',
	'moveNextFile',
	'movePreviousFile',
	'collapseFocusedFile',
	'expandFocusedFile',
	'toggleFocusedFileReviewed',
	'openFocusedFile',
	'openCommentComposer',
	'jumpToTop',
	'jumpToBottom',
	'toggleFullscreen',
	'escape',
])
export type TaskDiffReviewRequest = typeof TaskDiffReviewRequest.Type

// What the hook's registrations did when their key fired.
export const runTaskDiffReviewRequest = (
	request: TaskDiffReviewRequest,
	input: TaskDiffNavigationInput,
): Effect.Effect<void> => {
	switch (request) {
		case 'moveNext':
			return moveTaskDiffFocus(input, 1)
		case 'movePrevious':
			return moveTaskDiffFocus(input, -1)
		case 'extendRangeNext':
			return extendTaskDiffRange(input, 1)
		case 'extendRangePrevious':
			return extendTaskDiffRange(input, -1)
		case 'moveNextFile':
			return moveTaskDiffFocusFile(input, 1)
		case 'movePreviousFile':
			return moveTaskDiffFocusFile(input, -1)
		case 'collapseFocusedFile':
			return updateTaskDiffFocusedFile(input, 'collapse')
		case 'expandFocusedFile':
			return updateTaskDiffFocusedFile(input, 'expand')
		case 'toggleFocusedFileReviewed':
			return updateTaskDiffFocusedFile(input, 'reviewed')
		case 'openFocusedFile':
			return openTaskDiffFocusedFile(input)
		case 'openCommentComposer':
			return openTaskDiffCommentComposer(input)
		case 'jumpToTop':
			return jumpTaskDiffToTop(input)
		case 'jumpToBottom':
			return jumpTaskDiffToBottom(input)
		case 'toggleFullscreen':
			return toggleTaskDiffFullscreen(input)
		case 'escape':
			return escapeTaskDiffReview(input)
	}
}

const reviewPress = (
	keys: string,
	request: TaskDiffReviewRequest,
	config: {
		readonly scopes: readonly string[]
		readonly area: (typeof FOCUSED_AREAS)[keyof typeof FOCUSED_AREAS] | undefined
		readonly enableOnFormTags?: boolean
	},
): Stream.Stream<TaskDiffReviewRequest> =>
	appHotkeyStream(keys, {
		scopes: config.scopes,
		area: config.area,
		preventDefault: true,
		// The hook's callbacks stopped the event before running the command.
		stopPropagation: true,
		ignoreEventWhen: shouldIgnoreReviewCommand,
		enableOnFormTags: config.enableOnFormTags ?? false,
		enableOnContentEditable: config.enableOnFormTags ?? false,
	}).pipe(Stream.map(() => request))

// Every key the hook registered. Declare the Subscription keyed on the four primitives; nothing is bound while not `enabled`.
export const taskDiffReviewHotkeyStream = (input: {
	readonly enabled: boolean
	readonly navigationEnabled: boolean
	readonly isFullscreen: boolean
	readonly placement: DiffReviewPlacement | null
}): Stream.Stream<TaskDiffReviewRequest> => {
	if (!input.enabled) {
		return Stream.empty
	}
	const scopes = input.isFullscreen ? [HOTKEY_SCOPES.DIFF_FULLSCREEN] : INLINE_REVIEW_HOTKEY_SCOPES
	// The fullscreen controller has a local pane owner instead of using the spatial focus retained by the covered page.
	const area = input.isFullscreen
		? undefined
		: input.placement === 'sidebar'
			? FOCUSED_AREAS.RIGHT_PANE
			: FOCUSED_AREAS.MAIN
	const config = { scopes, area }
	const streams = [
		reviewPress('f', 'toggleFullscreen', config),
		reviewPress('Escape', 'escape', { ...config, enableOnFormTags: true }),
	]
	if (input.navigationEnabled) {
		streams.push(
			reviewPress('j', 'moveNext', config),
			reviewPress('k', 'movePrevious', config),
			reviewPress('shift+j', 'extendRangeNext', config),
			reviewPress('shift+k', 'extendRangePrevious', config),
			reviewPress('n', 'moveNextFile', config),
			reviewPress('p', 'movePreviousFile', config),
			reviewPress('h', 'collapseFocusedFile', config),
			reviewPress('l', 'expandFocusedFile', config),
			reviewPress('v', 'toggleFocusedFileReviewed', config),
			reviewPress('o', 'openFocusedFile', config),
			reviewPress('c', 'openCommentComposer', config),
			reviewPress('g>g', 'jumpToTop', config),
			reviewPress('shift+g', 'jumpToBottom', config),
		)
	}
	return Stream.mergeAll(streams, { concurrency: 'unbounded' })
}
