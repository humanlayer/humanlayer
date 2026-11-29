import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { DiffFileSortToggle } from '@humanlayer/ui/components/diff-review/diff-file-sort-toggle.ui'
import { getDiffFileTreeMessage, uniqueFilesByPath } from '@humanlayer/ui/components/diff-review/DiffFileTree'
import { DiffFileTree, DiffFileTreeCommand } from '@humanlayer/ui/components/diff-review/DiffFileTree.ui'
import { ReviewScopeControl } from '@humanlayer/ui/components/diff-review/review-scope-control.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { taskDiffDisplayPath } from '@humanlayer/ui/lib/diff-review/task-diff-display-path'
import { Effect, Schema, Stream } from 'effect'

import { appHotkeyStream } from '@/effect-ui/hotkeys.ui'
import type { TaskDiffFilesResult } from '@/hooks/diffs/useTaskDiffFiles'
import {
	seedTaskDiffFileOrderEffect,
	setTaskDiffFileSortEffect,
	setTaskDiffHideReviewedEffect,
	taskDiffFileVisibility,
	taskDiffReviewedEntriesStream,
} from '@/hooks/diffs/useTaskDiffFileVisibility.ui'
import type { TaskDiffReviewModel } from '@/hooks/diffs/useTaskDiffReviewModel'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { FOCUSED_AREAS } from '@/hooks/stores/focus-areas'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { type TaskDiffReviewMark, useTaskDiffReviewMarksStore } from '@/hooks/stores/taskDiffReviewMarksStore'
import { type DiffReviewPlacement, useTaskDiffReviewStore } from '@/hooks/stores/taskDiffReviewStore'
import { TaskDiffVisibilityStoreSchema, taskDiffVisibilityStream } from '@/hooks/stores/taskDiffVisibilityStore.ui'

import { navigateMountedTaskDiffFile } from './task-diff-navigation-registry'

const Placement = Schema.Literals(['sidebar', 'primary'])
const FileSort = Schema.Literals(['path', 'recent'])

export const TaskDiffChangesContentProps = Schema.Struct({
	/** The review model the page built: its files, selection and the open and placement requests. */
	model: opaque<TaskDiffReviewModel>(),
	allowPrimary: Schema.Boolean,
	/** The store `TaskDiffVisibilityStoreProvider` made for the task. */
	visibilityStore: TaskDiffVisibilityStoreSchema,
})

// `onOpenPlacement(placement)`: the file was opened, in this placement.
export const TaskDiffChangesContentEvents = UiSchema.TaggedEnum({
	RequestedOpenPlacement: { placement: Placement },
})

const TaskDiffChangesContentMessage = UiSchema.TaggedEnum({
	ChangedReviewedEntries: { entries: opaque<Readonly<Record<string, TaskDiffReviewMark>> | undefined>() },
	ChangedHideReviewed: { hideReviewed: Schema.Boolean },
	ChangedFileSort: { fileSort: FileSort },
	ChangedRevealedFileId: { fileId: Schema.NullOr(Schema.String) },
	PressedTreeKey: { action: DiffFileTreeCommand.fields.action },
	PickedHideReviewed: { hideReviewed: Schema.Boolean },
	PickedFileSort: { fileSort: FileSort },
	PickedTreeFile: { path: Schema.String },
	PickedPlacement: { value: Schema.String },
	SucceededOpenFile: { fileId: Schema.String, placement: Placement },
})

const HOTKEY_OPTIONS = {
	// Main review shadows the page scope, but Changes still owns RIGHT_PANE.
	scopes: [HOTKEY_SCOPES.SESSION_DETAIL, HOTKEY_SCOPES.TASK_DETAIL, HOTKEY_SCOPES.SESSION_DIFF_REVIEW],
	area: 'RIGHT_PANE' as const,
	preventDefault: true,
}

// Enter belongs to the focused tree. It is claimed before the file opens so the session-level Enter fallback cannot
// move focus back to the editor.
const ENTER_HOTKEY_OPTIONS = { ...HOTKEY_OPTIONS, preventDefault: true, stopPropagation: true }

const TREE_HOTKEYS = [
	{ keys: 'j', action: 'focusNext' },
	{ keys: 'k', action: 'focusPrevious' },
	{ keys: 'h', action: 'collapseFocused' },
	{ keys: 'l', action: 'expandFocused' },
	{ keys: 'n', action: 'focusNextSiblingDirectory' },
	{ keys: 'p', action: 'focusPreviousSiblingDirectory' },
	{ keys: 'g>g', action: 'focusFirst' },
	{ keys: 'shift+g', action: 'focusLast' },
] as const

const PLACEMENT_ITEMS = [
	{ value: 'sidebar', label: 'Sidebar' },
	{ value: 'primary', label: 'Main view' },
]

const isPlacement = (value: string): value is DiffReviewPlacement => value === 'sidebar' || value === 'primary'

// The tree wrapper's ref callback (focus the tree when the Changes pane already owns the keyboard) and its
// `onPointerDown` (focus the wrapper), as one mount: an element takes one.
const TrackTreeFocus = Mount.makeStream('TrackTreeFocus', { args: {} }, (node: HTMLElement) =>
	Stream.callback<typeof TaskDiffChangesContentMessage.Type>(
		Effect.fnUntraced(function* () {
			const onPointerDown = () => node.focus({ preventScroll: true })
			yield* Effect.acquireRelease(
				Effect.sync(() => {
					if (useFocusStore.getState().focusedArea === FOCUSED_AREAS.RIGHT_PANE) {
						node.focus({ preventScroll: true })
					}
					node.addEventListener('pointerdown', onPointerDown)
				}),
				() =>
					Effect.sync(() => {
						node.removeEventListener('pointerdown', onPointerDown)
					}),
			)
		}),
	),
)

const SeedFileOrder = Command.make(
	'app/diffs/SeedTaskDiffFileOrder',
	{ args: { store: TaskDiffVisibilityStoreSchema, files: opaque<TaskDiffFilesResult>() } },
	({ store, files }) => seedTaskDiffFileOrderEffect(store, files).pipe(Effect.as(Component.noop)),
)

const SetFileSort = Command.make(
	'app/diffs/SetTaskDiffFileSort',
	{ args: { store: TaskDiffVisibilityStoreSchema, files: opaque<TaskDiffFilesResult>(), fileSort: FileSort } },
	({ store, files, fileSort }) =>
		setTaskDiffFileSortEffect({ store, files, fileSort }).pipe(Effect.as(Component.noop)),
)

const SetHideReviewed = Command.make(
	'app/diffs/SetTaskDiffHideReviewed',
	{
		args: {
			store: TaskDiffVisibilityStoreSchema,
			taskId: Schema.String,
			files: opaque<TaskDiffFilesResult>(),
			reviewedIds: opaque<ReadonlySet<string>>(),
			hideReviewed: Schema.Boolean,
		},
	},
	({ store, taskId, files, reviewedIds, hideReviewed }) =>
		Effect.suspend(() =>
			setTaskDiffHideReviewedEffect({
				store,
				taskId,
				files,
				reviewedIds,
				selectedFileId: useTaskDiffReviewStore.getState().selectedFileByTask[taskId] ?? null,
				hideReviewed,
			}),
		).pipe(Effect.as(Component.noop)),
)

// `model.openFile(row.id)`: it selects the file and answers where it opened.
const OpenFile = Command.make(
	'app/diffs/OpenTaskDiffFile',
	{ args: { model: opaque<TaskDiffReviewModel>(), fileId: Schema.String } },
	({ model, fileId }) =>
		Effect.sync(() =>
			TaskDiffChangesContentMessage.SucceededOpenFile({ fileId, placement: model.openFile(fileId) }),
		),
)

const NavigateToFile = Command.make(
	'app/diffs/NavigateMountedTaskDiffFile',
	{ args: { taskId: Schema.String, placement: Placement, fileId: Schema.String } },
	({ taskId, placement, fileId }) =>
		Effect.sync(() => navigateMountedTaskDiffFile(taskId, placement, fileId)).pipe(Effect.as(Component.noop)),
)

const SetPreferredPlacement = Command.make(
	'app/diffs/SetPreferredTaskDiffPlacement',
	{ args: { model: opaque<TaskDiffReviewModel>(), placement: Placement } },
	({ model, placement }) => Effect.sync(() => model.setPreferredPlacement(placement)).pipe(Effect.as(Component.noop)),
)

type Props = typeof TaskDiffChangesContentProps.Type
type ModelState = {
	readonly reviewedEntries: Readonly<Record<string, TaskDiffReviewMark>> | undefined
	readonly hideReviewed: boolean
	readonly fileSort: typeof FileSort.Type
	readonly revealedFileId: string | null
}

// What `useTaskDiffFileVisibility()` returned, from the page's files and the stores' state held in the Model.
const visibilityOf = (props: Props, state: ModelState) =>
	taskDiffFileVisibility({
		files: props.model.files,
		reviewedEntries: state.reviewedEntries,
		selectedFileId: null,
		hideReviewed: state.hideReviewed,
		fileSort: state.fileSort,
		revealedFileId: state.revealedFileId,
		dismissedDeepLinkFileId: null,
	})

const treeItemsOf = (visibleFiles: ReturnType<typeof visibilityOf>['visibleFiles']) =>
	visibleFiles.map((row) => ({ path: taskDiffDisplayPath(row), status: row.changeType }))

const isTreeMounted = (props: Props, visibility: ReturnType<typeof visibilityOf>) =>
	getDiffFileTreeMessage(
		visibility.files.status,
		uniqueFilesByPath(treeItemsOf(visibility.visibleFiles)).length,
		visibility.files.error,
	) === null

/** Composes the changed-file navigator from an already-created review model. */
export const TaskDiffChangesContent = Html.component({
	name: 'TaskDiffChangesContent',
	props: TaskDiffChangesContentProps,
	model: Schema.Struct({
		reviewedEntries: opaque<Readonly<Record<string, TaskDiffReviewMark>> | undefined>(),
		hideReviewed: Schema.Boolean,
		fileSort: FileSort,
		revealedFileId: Schema.NullOr(Schema.String),
		treeCommand: Schema.NullOr(DiffFileTreeCommand),
	}),
	message: TaskDiffChangesContentMessage,
	events: TaskDiffChangesContentEvents,
	restore: false,
}).make({
	init: ($) => {
		const { visibilityStore, model } = $.props
		const { hideReviewed, fileSort, revealedFileId } = visibilityStore.getState()
		// The hook's mount effect: take the recency order once, when the review opens.
		return $.set({
			reviewedEntries: useTaskDiffReviewMarksStore.getState().reviewedByTask[model.taskId],
			hideReviewed,
			fileSort,
			revealedFileId,
			treeCommand: null,
		}).run(SeedFileOrder.make({ store: visibilityStore, files: model.files }))
	},
	update: {
		ChangedReviewedEntries: ($, { entries }) => $.evolve({ reviewedEntries: entries }),
		ChangedHideReviewed: ($, { hideReviewed }) => $.evolve({ hideReviewed }),
		ChangedFileSort: ($, { fileSort }) => $.evolve({ fileSort }),
		ChangedRevealedFileId: ($, { fileId }) => $.evolve({ revealedFileId: fileId }),
		PressedTreeKey: ($, { action }) => {
			if (!isTreeMounted($.props, visibilityOf($.props, $.model))) {
				return $.model
			}
			return $.evolve({ treeCommand: (current) => ({ id: (current?.id ?? 0) + 1, action }) })
		},
		PickedHideReviewed: ($, { hideReviewed }) => {
			const { reviewedIds, files } = visibilityOf($.props, $.model)
			return $.run(
				SetHideReviewed.make({
					store: $.props.visibilityStore,
					taskId: $.props.model.taskId,
					files,
					reviewedIds,
					hideReviewed,
				}),
			)
		},
		PickedFileSort: ($, { fileSort }) =>
			$.run(SetFileSort.make({ store: $.props.visibilityStore, files: $.props.model.files, fileSort })),
		PickedTreeFile: ($, { path }) => {
			const row = visibilityOf($.props, $.model).visibleFiles.find(
				(candidate) => taskDiffDisplayPath(candidate) === path,
			)
			return row === undefined ? $.model : $.run(OpenFile.make({ model: $.props.model, fileId: row.id }))
		},
		PickedPlacement: ($, { value }) =>
			isPlacement(value)
				? $.run(SetPreferredPlacement.make({ model: $.props.model, placement: value }))
				: $.model,
		SucceededOpenFile: ($, { fileId, placement }) =>
			$.emit(TaskDiffChangesContentEvents.RequestedOpenPlacement({ placement })).run(
				NavigateToFile.make({ taskId: $.props.model.taskId, placement, fileId }),
			),
	},
	subscriptions: ({ props, model }) => {
		const { visibilityStore } = props
		const { taskId } = props.model
		const treeMounted = isTreeMounted(props, visibilityOf(props, model))
		return [
			Subscription.make('reviewed-entries', [taskId], ([id]) =>
				taskDiffReviewedEntriesStream(id).pipe(
					Stream.map((entries) => TaskDiffChangesContentMessage.ChangedReviewedEntries({ entries })),
				),
			),
			Subscription.make('hide-reviewed', [taskId], () =>
				taskDiffVisibilityStream(visibilityStore, (state) => state.hideReviewed).pipe(
					Stream.map((hideReviewed) => TaskDiffChangesContentMessage.ChangedHideReviewed({ hideReviewed })),
				),
			),
			Subscription.make('file-sort', [taskId], () =>
				taskDiffVisibilityStream(visibilityStore, (state) => state.fileSort).pipe(
					Stream.map((fileSort) => TaskDiffChangesContentMessage.ChangedFileSort({ fileSort })),
				),
			),
			Subscription.make('revealed-file', [taskId], () =>
				taskDiffVisibilityStream(visibilityStore, (state) => state.revealedFileId).pipe(
					Stream.map((fileId) => TaskDiffChangesContentMessage.ChangedRevealedFileId({ fileId })),
				),
			),
			...TREE_HOTKEYS.map(({ keys, action }) =>
				Subscription.make(
					`tree-hotkey-${keys}`,
					appHotkeyStream(keys, HOTKEY_OPTIONS).pipe(
						Stream.map(() => TaskDiffChangesContentMessage.PressedTreeKey({ action })),
					),
				),
			),
			treeMounted &&
				Subscription.make(
					'tree-hotkey-enter',
					appHotkeyStream('enter', ENTER_HOTKEY_OPTIONS).pipe(
						Stream.map(() => TaskDiffChangesContentMessage.PressedTreeKey({ action: 'openFocusedFile' })),
					),
				),
		]
	},
	view: (h, model) => {
		const { model: review, allowPrimary } = h.props
		const visibility = visibilityOf(h.props, model)
		const { files, visibleFiles, reviewedIds, hideReviewed, fileSort, treeOrder } = visibility
		return h.div.class('flex h-full min-h-0 flex-1 flex-col').children(
			// The scope tabs stretch across the row, so they are clipped here and the sort button sits above them.
			// Without both, the tab strip covers the button and swallows its clicks.
			h.div.class('flex shrink-0 items-center gap-1 pr-1').children(
				h.div.class('min-w-0 flex-1 overflow-hidden').children(
					ReviewScopeControl(h, {
						hideReviewed,
						totalCount: files.rows.length,
						toReviewCount: files.rows.length - reviewedIds.size,
						onHideReviewedChange: (next) =>
							TaskDiffChangesContentMessage.PickedHideReviewed({ hideReviewed: next }),
						class: 'h-8 gap-0 px-1',
					}),
				),
				DiffFileSortToggle(h, {
					sort: fileSort,
					onSortChange: (next) => TaskDiffChangesContentMessage.PickedFileSort({ fileSort: next }),
					class: 'relative z-10 h-7 shrink-0 gap-1 px-1.5',
				}),
			),
			h.div
				.attr('tabindex', '-1')
				.class('min-h-0 flex-1 overflow-hidden outline-none')
				.onMount(TrackTreeFocus({}))
				.children(
					DiffFileTree(h, {
						props: {
							files: treeItemsOf(visibleFiles),
							order: treeOrder,
							status: files.status,
							error: files.error,
							command: model.treeCommand ?? undefined,
						},
						onEmit: {
							PickedFile: ({ path }) => TaskDiffChangesContentMessage.PickedTreeFile({ path }),
							OpenedFocusedFile: () => undefined,
						},
					}),
				),
			allowPrimary && review.canOpenPrimary
				? Select(h, {
						props: { items: PLACEMENT_ITEMS, value: review.preferredPlacement },
						onEmit: {
							RequestedOpen: () => undefined,
							RequestedClose: () => undefined,
							Picked: ({ value }) => TaskDiffChangesContentMessage.PickedPlacement({ value }),
						},
						view: (placementSelect) =>
							h.div.class('flex shrink-0 items-center gap-1.5 px-1 py-0.5').children(
								h.span.class('text-xs text-muted-foreground').children('Open files in'),
								SelectContent(h, placementSelect, {
									children: PLACEMENT_ITEMS.map((item) =>
										SelectItem(h, placementSelect, { value: item.value, children: [item.label] }),
									),
								}),
								SelectTrigger(h, placementSelect, {
									class: 'ml-auto h-6 w-28 px-1.5 text-xs',
									children: [SelectValue(h, placementSelect)],
								}).attr('aria-label', 'Open selected files in'),
							),
					})
				: null,
		)
	},
})
