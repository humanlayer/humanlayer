import { Command, Component, Mount, Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Task } from '@humanlayer/db/tables/tasks'
import type {
	TaskDiffFileBaselineRowType,
	TaskDiffFileRowType,
	TaskDiffFileVersionRowType,
} from '@humanlayer/streams/diff'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { clearDraftField, readDraft, writeDraftField } from '@humanlayer/ui/hooks/use-draft-field.ui'
import {
	type DiffReviewComparison,
	getComparisonDiff,
	getDiffLineCounts,
} from '@humanlayer/ui/lib/diff-review/build-code-view-items'
import { diffCommentSideToPierre, pierreSideToDiffComment } from '@humanlayer/ui/lib/diff-review/diff-comment-anchor'
import {
	type AnnotationSide,
	areOptionsEqual,
	DIFFS_TAG_NAME,
	type FileDiffMetadata,
	FileDiff,
	type FileDiffOptions,
	getLineAnnotationName,
} from '@pierre/diffs'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Check, ChevronRight, GitBranch, MessageSquare, X } from 'lucide'

import type { TaskDiffResource } from '@/components/diffs/task-diff-context.ui'
import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import {
	type TaskDiffCommentsRead,
	taskDiffComments,
	taskDiffCommentsStream,
} from '@/hooks/diffs/useTaskDiffComments.ui'
import { taskDiffComparisons } from '@/hooks/diffs/useTaskDiffComparisons.ui'
import type { TaskDiffFilesResult } from '@/hooks/diffs/useTaskDiffFiles.ui'
import { taskDiffFileRowsStream, taskDiffFilesResult } from '@/hooks/diffs/useTaskDiffFiles.ui'
import {
	setTaskDiffComparison,
	setTaskDiffReviewed,
	taskDiffComparisonStream,
	taskDiffReviewedEntriesStream,
	taskDiffUnmarkedEntriesStream,
} from '@/hooks/diffs/useTaskDiffReviewedState.ui'
import {
	decodeTaskDiffBaselines,
	decodeTaskDiffVersions,
	taskDiffBaselineRowsStream,
	taskDiffVersionRowsStream,
	taskDiffVersionsResult,
} from '@/hooks/diffs/useTaskDiffVersions.ui'
import { type DiffComparison, type TaskDiffReviewMark, taskDiffFileKey } from '@/hooks/stores/taskDiffReviewMarksStore'
import {
	TaskDiffVisibilityStoreSchema,
	type TaskDiffVisibilityStore,
	taskDiffVisibilityStream,
} from '@/hooks/stores/taskDiffVisibilityStore.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'
import { type DiffLinePoint, diffLineDraftKey, draftedDiffLines } from '@/minimalist/lib/comment-drafts.shared'
import { sessionOf, sessionStream, taskBranch } from '@/minimalist/lib/data.ui'
import {
	authorPerson,
	type DiffThread,
	type DiffWriteIdentity,
	deleteDiffComment,
	diffCommentsMessage,
	diffThreadsOf,
	fileThreads,
	type LineTarget,
	lineThreads,
	resolveDiffThreads,
	saveDiffComment,
	threadFileId,
	threadOf,
	threadPlace,
} from '@/minimalist/lib/diff-comments.ui'
import { plural } from '@/minimalist/lib/format'
import type { PanelFocus } from '@/minimalist/lib/thread-panel.ui'
import { ScrollOnce } from '@/minimalist/lib/thread-panel.ui'
import { ActionState, canRunAction, idleAction, settledAction, startedAction } from '@/minimalist/lib/use-action.ui'

import { Byline } from './Avatar.ui'
import { ChangedFileTree } from './ChangedFileTree.ui'
import { askAgent, runningOf } from './PullRequestPanel.ui'
import { Segmented } from './SettingsControls.ui'
import { ShipActions } from './ShipActions.ui'

export const MARK: Record<TaskDiffFileRowType['changeType'], string> = {
	modified: 'M',
	added: 'A',
	deleted: 'D',
	renamed: 'R',
}
export const SCOPES: Array<{ value: 'task' | 'session'; label: string }> = [
	{ value: 'task', label: 'Whole task' },
	{ value: 'session', label: 'This session' },
]
/** What each file's diff starts from, shared with the standard review. */
export const COMPARISONS: Array<{ value: DiffComparison; label: string }> = [
	{ value: 'since-last-review', label: 'Since last review' },
	{ value: 'since-task-start', label: 'Since task start' },
]
/** Past this many files, each one starts folded so the panel reads as a list. */
export const FOLD_AFTER = 8

/**
 * The file a request names: a diff file ID from a link, or a path from the
 * transcript, which is absolute where diff rows are relative to the repository.
 */
export function findTarget(files: readonly TaskDiffFileRowType[], name: string | undefined) {
	if (!name) return undefined
	return files.find((file) => name === file.id || name === file.path || name.endsWith(`/${file.path}`))
}

/** GitHub's palettes, matching the code colors in documents. */
export const PATCH_THEME = { light: 'github-light', dark: 'github-dark' } as const
/** Pierre draws in its own shadow root; this trims its chrome to the panel's. */
export const PATCH_CSS = `
	:host {
		--diffs-gap-block: 0px;
		--diffs-gap-fallback: 0px;
	}
	[data-code] {
		padding-top: 0 !important;
		padding-bottom: 2px !important;
	}
	[data-code] span {
		font-style: normal !important;
	}
	[data-separator-content],
	[data-separator-wrapper],
	[data-utility-button] {
		border-radius: 0 !important;
	}
	[data-utility-button] {
		background-color: var(--fg) !important;
		color: var(--bg) !important;
		border-radius: 4px !important;
	}
`

/** Why a file shows a note in place of its lines, if it does. */
export function patchNote(
	file: TaskDiffFileRowType,
	comparison: DiffReviewComparison | undefined,
	omitted: boolean,
	loading: boolean,
	hunkCount: number,
): string | null {
	if (file.binary) return 'Binary file'
	if (omitted) return 'This diff is too large to show here.'
	if (!comparison) return loading ? 'Loading…' : 'The diff for this file is not available yet.'
	if (hunkCount > 0) return null
	if (file.changeType === 'added') return 'Empty file'
	if (file.changeType === 'renamed') return 'Renamed with no line changes'
	return 'No line changes'
}

// -- Reads and derived values ----------------------------------------------------------------------------------------

type FilesRead = Parameters<typeof taskDiffFilesResult>[0]['streamRows']
type SessionRead = Stream.Success<ReturnType<typeof sessionStream>>
type FilesLiveRead = Stream.Success<ReturnType<typeof taskDiffFileRowsStream>>
type BaselinesLiveRead = Stream.Success<ReturnType<typeof taskDiffBaselineRowsStream>>
type VersionsLiveRead = Stream.Success<ReturnType<typeof taskDiffVersionRowsStream>>

const FileSort = Schema.Literals(['path', 'recent'])
const Scope = Schema.Literals(['task', 'session'])
const Comparison = Schema.Literals(['since-last-review', 'since-task-start'])
const Side = Schema.Literals(['old', 'new'])
const PierreSide = Schema.Literals(['additions', 'deletions'])

type Marks = Readonly<Record<string, TaskDiffReviewMark>>

// One-entry memo by argument identity, so a view that runs on every keystroke does not recompute what did not change.
const memoLast = <Args extends ReadonlyArray<unknown>, A>(compute: (...args: Args) => A): ((...args: Args) => A) => {
	let last: { readonly args: Args; readonly value: A } | undefined
	return (...args) => {
		if (last !== undefined && last.args.every((arg, index) => Object.is(arg, args[index]))) {
			return last.value
		}
		const value = compute(...args)
		last = { args, value }
		return value
	}
}

// Each panel makes its own memos in `init`; `useMemo` was per instance too.
const makeDerive = () => ({
	files: memoLast(
		(
			task: Pick<Task, 'id' | 'organization_id' | 'workspace_id' | 'workspace_state'>,
			resource: Pick<TaskDiffResource, 'filesStatus' | 'filesError'>,
			streamRows: FilesRead,
			fileSort: 'path' | 'recent',
			fileOrderIds: readonly string[],
		) =>
			taskDiffFilesResult({
				taskId: task.id,
				organizationId: task.organization_id,
				workspaceId: task.workspace_id ?? null,
				workspaceState: task.workspace_state ?? null,
				filesStatus: resource.filesStatus,
				filesError: resource.filesError,
				streamRows,
				fileSort,
				fileOrderIds,
			}),
	),
	baselines: memoLast(decodeTaskDiffBaselines),
	versions: memoLast(decodeTaskDiffVersions),
	versionsResult: memoLast(
		(
			task: Pick<Task, 'id' | 'organization_id'>,
			resource: Pick<TaskDiffResource, 'databases' | 'protocol' | 'versionsStatus' | 'versionsError'>,
			baselines: ReadonlyMap<string, TaskDiffFileBaselineRowType>,
			versions: ReadonlyMap<string, TaskDiffFileVersionRowType>,
		) =>
			taskDiffVersionsResult({
				taskId: task.id,
				organizationId: task.organization_id,
				resource,
				baselines,
				versions,
			}),
	),
	comparisons: memoLast(
		(
			rows: readonly TaskDiffFileRowType[],
			versions: Parameters<typeof taskDiffComparisons>[1],
			comparison: DiffComparison,
			reviewed: Marks,
			unmarked: Marks,
		) => taskDiffComparisons(rows, versions, { comparison, reviewed, unmarked }),
	),
	comparisonOf: memoLast(
		(comparisons: readonly DiffReviewComparison[]) =>
			new Map(comparisons.map((comparison) => [comparison.fileId, comparison] as const)),
	),
	comments: memoLast(taskDiffComments),
	threads: memoLast(diffThreadsOf),
})
type Derive = ReturnType<typeof makeDerive>

const ReviewPanelProps = Schema.Struct({
	task: opaque<Task>(),
	sessionId: Schema.NullOr(Schema.String),
	/** A file to open and scroll to, or a comment whose thread to show. Each new request scrolls again. */
	focus: Schema.optional(Schema.NullOr(opaque<PanelFocus>())),
	/** What `useTaskDiffDatabases()` returned: the task's diff streams. */
	resource: opaque<TaskDiffResource>(),
	/** The store `TaskDiffVisibilityStoreProvider` made for the task. */
	visibilityStore: TaskDiffVisibilityStoreSchema,
	/** What `useMinimalistDark()` returned. */
	dark: Schema.Boolean,
})
type ReviewPanelProps = typeof ReviewPanelProps.Type

const reviewPanelModelFields = {
	filesRead: opaque<FilesLiveRead>(),
	fileSort: FileSort,
	fileOrderIds: opaque<readonly string[]>(),
	baselinesRead: opaque<BaselinesLiveRead>(),
	versionsRead: opaque<VersionsLiveRead>(),
	entries: opaque<Marks>(),
	unmarkedEntries: opaque<Marks>(),
	comparison: Comparison,
	commentsRead: opaque<TaskDiffCommentsRead>(),
	members: opaque<OrgMembersState>(),
	userInfo: opaque<UserInfoState>(),
	session: opaque<SessionRead>(),
	scope: Scope,
	filter: Schema.String,
	selectedFile: Schema.NullOr(Schema.String),
	visitedFiles: Schema.Array(Schema.String),
	folded: Schema.Record(Schema.String, Schema.Boolean),
	handled: Schema.NullOr(opaque<PanelFocus>()),
	agent: ActionState,
	// The threads the message being sent covers: resolved once it lands.
	sentRootIds: Schema.Array(Schema.String),
	derive: opaque<Derive>(),
}
const ReviewPanelModel = Schema.Struct(reviewPanelModelFields)
type ReviewPanelModel = typeof ReviewPanelModel.Type

// A live read that has not delivered yet: the first render of a query that has not answered.
const pendingRead = <A extends { readonly isReady: boolean; readonly isLoading: boolean }>(read: A): A => ({
	...read,
	isReady: false,
	isLoading: true,
})

const NO_MARKS: Marks = {}
const NO_ORDER: readonly string[] = []
const LOADING_FILES: TaskDiffFilesResult = { rows: [], status: 'loading', error: null }

// Everything `ReviewPanel` read through hooks: the task's files, versions, comparisons and open threads.
const reviewOf = (model: ReviewPanelModel, props: ReviewPanelProps) => {
	const { task, resource } = props
	const { derive } = model
	// Until the first read of an open stream arrives, the panel is loading, as the hook's first render had the rows already.
	const filesPending = resource.filesStatus === 'ready' && !model.filesRead.isEnabled
	const filesResult = derive.files(task, resource, model.filesRead.data, model.fileSort, model.fileOrderIds)
	const files = filesResult.status === 'ready' && filesPending ? LOADING_FILES : filesResult
	const versionsPending =
		resource.versionsStatus === 'ready' && !(model.baselinesRead.isEnabled && model.versionsRead.isEnabled)
	const versionsResult = derive.versionsResult(
		task,
		resource,
		derive.baselines(model.baselinesRead.data),
		derive.versions(model.versionsRead.data),
	)
	const versions =
		versionsResult.status === 'ready' && versionsPending
			? { ...versionsResult, status: 'loading' as const }
			: versionsResult
	const { comparisons, omittedFileIds } = derive.comparisons(
		files.rows,
		versionsResult,
		model.comparison,
		model.entries,
		model.unmarkedEntries,
	)
	const comments = derive.comments(model.commentsRead, model.members)
	const { threads, loading: commentsLoading } = derive.threads(comments, files.rows, comparisons)
	return {
		files,
		versions,
		omittedFileIds,
		comparisonOf: derive.comparisonOf(comparisons),
		threads,
		commentsLoading,
	}
}
type Review = ReturnType<typeof reviewOf>

// The files the scope and filter show, and the one on screen.
const selectionOf = (model: ReviewPanelModel, props: ReviewPanelProps, review: Review) => {
	const shown = review.files.rows.filter(
		(file) =>
			(model.scope === 'task' || file.sessionId === props.sessionId) &&
			(!model.filter || file.path.toLowerCase().includes(model.filter.toLowerCase())),
	)
	const activeFile = shown.find((file) => file.id === model.selectedFile)?.id ?? shown[0]?.id
	return { shown, activeFile }
}

// The linked file and thread, once everything above them has loaded.
const focusOf = (props: ReviewPanelProps, review: Review) => {
	const focus = props.focus ?? null
	const focusThread = focus?.comment ? threadOf(review.threads, focus.comment) : undefined
	const target = findTarget(review.files.rows, focusThread ? threadFileId(focusThread) : focus?.file)
	// Wait for everything that sets the list's height, or the scroll lands short.
	const settled =
		review.files.status !== 'loading' &&
		review.versions.status !== 'loading' &&
		!(focus?.comment && review.commentsLoading)
	return { focus, focusThread, target, settled }
}

// A request is an object that is new each time a link is followed: this numbers them for a Subscription's key.
const requestNumbers = new WeakMap<object, number>()
let requestsNumbered = 0
const requestNumber = (request: PanelFocus | null): number => {
	if (request === null) {
		return 0
	}
	const known = requestNumbers.get(request)
	if (known !== undefined) {
		return known
	}
	requestsNumbered += 1
	requestNumbers.set(request, requestsNumbered)
	return requestsNumbered
}

// The task's changed files as `useTaskDiffFiles` read them: the rows of the open stream, and the order the store asks for.
export const filesSubscriptions = <Msg>(
	input: {
		readonly task: Task
		readonly resource: TaskDiffResource
		readonly visibilityStore: TaskDiffVisibilityStore
	},
	on: {
		readonly files: (read: FilesLiveRead) => Msg
		readonly fileSort: (fileSort: 'path' | 'recent') => Msg
		readonly fileOrder: (ids: readonly string[]) => Msg
	},
) => {
	const { task, resource, visibilityStore } = input
	const filesOpen = resource.filesStatus === 'ready' && resource.databases.files !== null
	return [
		Subscription.make('files', [filesOpen], ([open]) =>
			taskDiffFileRowsStream(open ? resource.databases.files : null).pipe(Stream.map(on.files)),
		),
		Subscription.make('file-sort', [task.id], () =>
			taskDiffVisibilityStream(visibilityStore, (state) => state.fileSort).pipe(Stream.map(on.fileSort)),
		),
		Subscription.make('file-order', [task.id], () =>
			taskDiffVisibilityStream(visibilityStore, (state) => state.fileOrderIds).pipe(Stream.map(on.fileOrder)),
		),
	]
}

// -- Thread card -----------------------------------------------------------------------------------------------------

/** One saved thread: who said what, then resolve, or delete when it's yours. Give each one a `key` where a view draws several. */
const ThreadCard = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly thread: DiffThread
		/** The link request that names this thread, if one does. */
		readonly focus: PanelFocus | null
		readonly userId: string | undefined
		readonly onResolve: Msg
		readonly onRemove: Msg
	},
) => {
	const { thread, focus } = input
	const place = threadPlace(thread)
	return h.div
		.key(thread.root.id)
		.class('lc', focus !== null && 'on')
		.onMount(ScrollOnce({ request: focus, block: 'center' }))
		.children(
			h.div.class('lc-t').children(
				place ? h.div.class('lc-w').children(place) : null,
				[thread.root, ...thread.replies].map((comment) =>
					h.div
						.key(comment.id)
						.class('lc-c')
						.children(
							Byline(h, { key: comment.id, ...authorPerson(comment), size: 16 }),
							h.div
								.class('lc-x')
								.children(
									comment.is_deleted
										? h.span.class('muted').children('Comment deleted')
										: comment.content_text,
								),
						),
				),
			),
			h.button
				.attrs({ type: 'button', 'aria-label': 'Resolve comment', title: 'Resolve' })
				.class('iconbtn')
				.on('click', input.onResolve)
				.children(Icon(h, 'Check', Check, { class: 'i sm' })),
			thread.root.created_by_user_id === input.userId
				? h.button
						.attrs({ type: 'button', 'aria-label': 'Delete comment', title: 'Delete' })
						.class('iconbtn')
						.on('click', input.onRemove)
						.children(Icon(h, 'X', X, { class: 'i sm' }))
				: null,
		)
}

// -- Line comment composer -------------------------------------------------------------------------------------------

const WriteDraft = Command.make(
	'app/minimalist/WriteReviewDraft',
	{ args: { key: Schema.String, value: Schema.String } },
	({ key, value }) =>
		Effect.sync(() => {
			writeDraftField(key, value)
			return Component.noop
		}),
)

const ClearDraft = Command.make('app/minimalist/ClearReviewDraft', { args: { key: Schema.String } }, ({ key }) =>
	Effect.sync(() => {
		clearDraftField(key)
		return Component.noop
	}),
)

// React's `autoFocus`: a box you just opened takes focus; one that came back with its draft leaves it where it is.
const FocusComposer = Mount.make(
	'FocusReviewComposer',
	{ args: { focus: Schema.Boolean } },
	(node: HTMLTextAreaElement, { focus }) =>
		Effect.sync(() => {
			if (focus) {
				node.focus()
				node.setSelectionRange(node.value.length, node.value.length)
			}
			return Component.noop
		}),
)

const DiffLineComposerProps = Schema.Struct({
	draftKey: Schema.String,
	label: Schema.String,
	/** You just opened it; a box that came back with its draft leaves focus where it is. */
	focus: Schema.Boolean,
})

export const DiffLineComposerEvents = UiSchema.TaggedEnum({
	// Escape or Discard: the box closes and the parent stops drawing it.
	Closed: {},
	Submitted: { text: Schema.String },
})

export const DiffLineComposerMessage = UiSchema.TaggedEnum({
	UpdatedText: { text: Schema.String },
	PressedEscape: {},
	SubmittedForm: {},
	ClickedDiscard: {},
})

/**
 * A comment being written on one diff line. Its text is a draft under `draftKey`, so it survives a reload or a closed
 * panel: Escape closes the box and keeps it, Discard throws it away. Seeded once; after that the box owns its text.
 *   DiffLineComposer(h, { key, props: { draftKey, label, focus }, onEmit: { Closed: ..., Submitted: ({ text }) => ... } })
 */
export const DiffLineComposer = Html.component({
	name: 'ReviewDiffLineComposer',
	props: DiffLineComposerProps,
	model: Schema.Struct({ text: Schema.String }),
	message: DiffLineComposerMessage,
	events: DiffLineComposerEvents,
	restore: false,
}).make({
	init: ({ props }) => ({ text: readDraft(props.draftKey) }),
	update: {
		UpdatedText: ($, { text }) => $.evolve({ text }).run(WriteDraft.make({ key: $.props.draftKey, value: text })),
		PressedEscape: ($) => $.emit(DiffLineComposerEvents.Closed()),
		SubmittedForm: ($) => {
			const text = $.model.text.trim()
			return text ? $.emit(DiffLineComposerEvents.Submitted({ text })) : $.model
		},
		ClickedDiscard: ($) => $.run(ClearDraft.make({ key: $.props.draftKey })).emit(DiffLineComposerEvents.Closed()),
	},
	view: (h, model) => {
		const { label, focus } = h.props
		const hasText = model.text.trim() !== ''
		return h.form
			.class('lc', 'edit')
			.on('submit', DiffLineComposerMessage.SubmittedForm())
			.children(
				h.textarea
					.attrs({ rows: '2', 'aria-label': label, placeholder: 'What should change here' })
					.value(model.text)
					.on('input', ({ value }) => DiffLineComposerMessage.UpdatedText({ text: value }))
					.on(
						'keydown',
						({ key, meta, ctrl }) => {
							if (key === 'Escape') {
								return DiffLineComposerMessage.PressedEscape()
							}
							return key === 'Enter' && (meta || ctrl)
								? DiffLineComposerMessage.SubmittedForm()
								: undefined
						},
						{ preventDefault: true },
					)
					.onMount(FocusComposer({ focus })),
				h.div.class('acts').children(
					h.button
						.attrs({ type: 'button', title: hasText ? 'Close and throw away what you wrote' : undefined })
						.class('btn', 'ghost')
						.on('click', DiffLineComposerMessage.ClickedDiscard())
						.children(hasText ? 'Discard' : 'Cancel'),
					h.button
						.attrs({ type: 'submit' })
						.class('btn', 'primary')
						.disabled(!hasText)
						.children('Add comment'),
				),
			)
	},
})

// -- One file's patch ------------------------------------------------------------------------------------------------

/** What sits under a diff line: a saved thread, or a comment you are writing. */
type LineNote = { kind: 'thread'; thread: DiffThread } | { kind: 'draft'; point: DiffLinePoint }

type PatchLine = { readonly side: AnnotationSide; readonly line: number }

// Pierre's `FileDiff` on the host node, as the React `FileDiff` drove it: hydrate once, then `setOptions` and `render` on each
// change, forcing a re-render only when the options differ. The shared worker pool colors code in the standard UI's theme,
// so this view colors its own (no pool). It reports the line the user opens a comment box on.
const DrawFileDiff = Mount.makeStream(
	'DrawReviewFileDiff',
	{
		args: {
			diff: opaque<FileDiffMetadata>(),
			dark: Schema.Boolean,
			annotations: Schema.Array(Schema.Struct({ side: PierreSide, lineNumber: Schema.Number })),
		},
	},
	(node: unknown, _args, changes) =>
		Stream.callback<PatchLine>(
			Effect.fnUntraced(function* (queue) {
				let instance: FileDiff | undefined
				yield* Effect.addFinalizer(() =>
					Effect.sync(() => {
						instance?.cleanUp()
						instance = undefined
					}),
				)
				yield* Stream.runForEach(changes, ({ diff, dark, annotations }) =>
					Effect.sync(() => {
						if (!(node instanceof HTMLElement)) {
							return
						}
						const options: FileDiffOptions<undefined> = {
							theme: dark ? PATCH_THEME.dark : PATCH_THEME.light,
							themeType: dark ? 'dark' : 'light',
							diffStyle: 'unified',
							diffIndicators: 'classic',
							lineDiffType: 'word-alt',
							overflow: 'wrap',
							disableFileHeader: true,
							enableGutterUtility: true,
							onGutterUtilityClick: (range) => {
								Queue.offerUnsafe(queue, {
									side: range.endSide ?? range.side ?? 'additions',
									line: range.end,
								})
							},
							onLineNumberClick: (line) => {
								Queue.offerUnsafe(queue, { side: line.annotationSide, line: line.lineNumber })
							},
							unsafeCSS: PATCH_CSS,
						}
						const lineAnnotations = annotations.map(({ side, lineNumber }) => ({ side, lineNumber }))
						if (instance === undefined) {
							instance = new FileDiff(options, undefined, true)
							instance.hydrate({
								fileDiff: diff,
								fileContainer: node,
								lineAnnotations,
								prerenderedHTML: undefined,
							})
						}
						const forceRender = !areOptionsEqual(instance.options, options)
						instance.setOptions(options)
						instance.render({ forceRender, fileDiff: diff, lineAnnotations })
					}),
				).pipe(Effect.forkScoped)
			}),
		),
)

const PointSchema = Schema.Struct({ side: Side, line: Schema.Number })

const samePoint = (left: DiffLinePoint | null, right: DiffLinePoint) =>
	left?.side === right.side && left.line === right.line

const PatchBodyProps = Schema.Struct({
	task: opaque<Task>(),
	file: opaque<TaskDiffFileRowType>(),
	/** The two versions this file's diff is between. */
	comparison: opaque<DiffReviewComparison>(),
	diff: opaque<FileDiffMetadata>(),
	/** The task's open threads; each shows under its line, or above the diff once its line is gone. */
	threads: opaque<readonly DiffThread[]>(),
	/** A thread a link asked for, marked and scrolled to. */
	focused: Schema.NullOr(opaque<{ rootId: string; request: PanelFocus }>()),
	identity: opaque<DiffWriteIdentity>(),
	dark: Schema.Boolean,
})

export const PatchBodyEvents = UiSchema.TaggedEnum({
	RequestedResolve: { rootId: Schema.String },
	RequestedRemove: { commentId: Schema.String },
	RequestedToast: { text: Schema.String },
})

export const PatchBodyMessage = UiSchema.TaggedEnum({
	OpenedLine: { side: PierreSide, line: Schema.Number },
	ClosedComposer: { point: PointSchema },
	SubmittedComposer: { point: PointSchema, text: Schema.String },
	SettledSaveComment: { toast: Schema.NullOr(Schema.String) },
	ClickedResolveThread: { rootId: Schema.String },
	ClickedRemoveComment: { commentId: Schema.String },
})

// Saves one line comment, and drops its draft once it has saved.
const SaveLineComment = Command.make(
	'app/minimalist/SaveReviewLineComment',
	{
		args: {
			task: opaque<Task>(),
			identity: opaque<DiffWriteIdentity>(),
			target: opaque<LineTarget>(),
			text: Schema.String,
			draftKey: Schema.String,
		},
	},
	({ task, identity, target, text, draftKey }) =>
		saveDiffComment(task, identity, target, text).pipe(
			Effect.tap((outcome) => (outcome.saved ? Effect.sync(() => clearDraftField(draftKey)) : Effect.void)),
			Effect.map((outcome) => PatchBodyMessage.SettledSaveComment({ toast: outcome.toast })),
		),
)

const draftFileOf = (task: Task, file: TaskDiffFileRowType) => ({
	taskId: task.id,
	repoId: file.repoId,
	path: file.path,
})

/**
 * A file's diff with its line comments: Pierre draws the lines, and each thread or comment box sits in the slot of its line.
 * It owns which lines have a box open. Lines with a comment half written open again, without focus; the one you click takes it.
 *   PatchBody(h, { key: file.id, props: { task, file, comparison, diff, threads, focused, identity, dark }, onEmit: { ... } })
 */
export const PatchBody = Html.component({
	name: 'ReviewPatchBody',
	props: PatchBodyProps,
	model: Schema.Struct({ points: Schema.Array(PointSchema), opened: Schema.NullOr(PointSchema) }),
	message: PatchBodyMessage,
	events: PatchBodyEvents,
	restore: false,
}).make({
	init: ({ props }) => ({ points: draftedDiffLines(draftFileOf(props.task, props.file)), opened: null }),
	update: {
		OpenedLine: ($, { side, line }) => {
			const point: DiffLinePoint = { side: pierreSideToDiffComment(side), line }
			return $.evolve({
				points: (points) => (points.some((other) => samePoint(other, point)) ? points : [...points, point]),
				opened: point,
			})
		},
		ClosedComposer: ($, { point }) =>
			$.evolve({
				points: (points) => points.filter((other) => !samePoint(other, point)),
				opened: (opened) => (samePoint(opened, point) ? null : opened),
			}),
		SubmittedComposer: ($, { point, text }) =>
			$.evolve({
				points: (points) => points.filter((other) => !samePoint(other, point)),
				opened: (opened) => (samePoint(opened, point) ? null : opened),
			}).run(
				SaveLineComment.make({
					task: $.props.task,
					identity: $.props.identity,
					target: { file: $.props.file, comparison: $.props.comparison, ...point },
					text,
					draftKey: diffLineDraftKey(draftFileOf($.props.task, $.props.file), point),
				}),
			),
		SettledSaveComment: ($, { toast }) =>
			toast === null ? $.model : $.emit(PatchBodyEvents.RequestedToast({ text: toast })),
		ClickedResolveThread: ($, { rootId }) => $.emit(PatchBodyEvents.RequestedResolve({ rootId })),
		ClickedRemoveComment: ($, { commentId }) => $.emit(PatchBodyEvents.RequestedRemove({ commentId })),
	},
	view: (h, model) => {
		const { task, file, diff, threads, focused, identity, dark } = h.props
		const focusFor = (thread: DiffThread) => (thread.root.id === focused?.rootId ? focused.request : null)
		const card = (thread: DiffThread) =>
			ThreadCard(h, {
				thread,
				focus: focusFor(thread),
				userId: identity.userId,
				onResolve: PatchBodyMessage.ClickedResolveThread({ rootId: thread.root.id }),
				onRemove: PatchBodyMessage.ClickedRemoveComment({ commentId: thread.root.id }),
			})
		const draftFile = draftFileOf(task, file)
		const notes = [
			...lineThreads(threads, file.id).map(({ thread, side, line }) => ({
				side: diffCommentSideToPierre(side),
				lineNumber: line,
				note: { kind: 'thread', thread } as const satisfies LineNote,
			})),
			...model.points.map((point) => ({
				side: diffCommentSideToPierre(point.side),
				lineNumber: point.line,
				note: { kind: 'draft', point } as const satisfies LineNote,
			})),
		]
		return h.div.class('rf-body').children(
			fileThreads(threads, file.id).map(card),
			h
				.el(DIFFS_TAG_NAME)
				.onMount(
					DrawFileDiff({
						diff,
						dark,
						annotations: notes.map(({ side, lineNumber }) => ({ side, lineNumber })),
					}).pipe(Mount.map(({ side, line }) => PatchBodyMessage.OpenedLine({ side, line }))),
				)
				.children(
					notes.map(({ side, lineNumber, note }) => {
						const slot = getLineAnnotationName({ side, lineNumber })
						if (note.kind === 'thread') {
							return h.div
								.key(`thread:${note.thread.root.id}`)
								.attr('slot', slot)
								.children(card(note.thread))
						}
						const { point } = note
						return h.div
							.key(`draft:${point.side}:${point.line}`)
							.attr('slot', slot)
							.children(
								DiffLineComposer(h, {
									key: `${point.side}:${point.line}`,
									props: {
										draftKey: diffLineDraftKey(draftFile, point),
										label: `Comment on line ${point.line}`,
										focus: samePoint(model.opened, point),
									},
									onEmit: {
										Closed: () => PatchBodyMessage.ClosedComposer({ point }),
										Submitted: ({ text }) => PatchBodyMessage.SubmittedComposer({ point, text }),
									},
								}),
							)
					}),
				),
		)
	},
})

// -- One file --------------------------------------------------------------------------------------------------------

/** A file's section: its header with the fold and viewed buttons, then `children` (its patch, while open). */
const ReviewFile = <Msg, C extends View.Children<Msg>>(
	h: Html.H<Msg>,
	input: {
		readonly file: TaskDiffFileRowType
		readonly comparison: DiffReviewComparison | undefined
		readonly open: boolean
		readonly viewed: boolean
		readonly commentCount: number
		readonly scrollRequest: PanelFocus | null
		readonly onToggle: Msg
		readonly onViewed: Msg
		readonly children: C
	},
) => {
	const { file, comparison, open, viewed, commentCount } = input
	const slash = file.path.lastIndexOf('/')
	// Since your review, the counts are the change on screen rather than the whole task's.
	const sinceReview = comparison?.sourceVersionId ? getComparisonDiff(comparison) : null
	const counts = sinceReview ? getDiffLineCounts(sinceReview) : file
	return h.section
		.class('rf', viewed && 'viewed')
		.attr('aria-label', file.path)
		.onMount(ScrollOnce({ request: input.scrollRequest, block: 'start' }))
		.children(
			h.div.class('rf-h').children(
				h.button
					.attrs({
						type: 'button',
						'aria-expanded': String(open),
						title: file.prevPath ? `${file.prevPath} → ${file.path}` : file.path,
					})
					.class('rf-t')
					.on('click', input.onToggle)
					.children(
						Icon(h, 'ChevronRight', ChevronRight, { class: open ? 'i sm chev open' : 'i sm chev' }),
						h.span
							.class('mark', file.changeType)
							.attr('aria-label', file.changeType)
							.children(MARK[file.changeType]),
						h.span
							.class('path')
							.children(
								h.span.class('dir').children(file.path.slice(0, slash + 1)),
								file.path.slice(slash + 1),
							),
						h.span.class('sp'),
						commentCount > 0 ? h.span.class('ccount').children(String(commentCount)) : null,
						sinceReview ? h.span.class('muted').children('since your review') : null,
						h.span.class('add').children(`+${counts.additions}`),
						h.span.class('del').children(`−${counts.deletions}`),
					),
				h.button
					.attrs({
						type: 'button',
						'aria-pressed': String(viewed),
						title: viewed ? 'Mark as not viewed' : 'Mark as viewed',
					})
					.class('viewed-btn', viewed && 'on')
					.on('click', input.onViewed)
					.children(Icon(h, 'Check', Check, { class: 'i sm', strokeWidth: 2 }), 'Viewed'),
			),
			input.children,
		)
}

// -- The panel -------------------------------------------------------------------------------------------------------

export const ReviewPanelEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })
export type ReviewPanelEvents = typeof ReviewPanelEvents.Type

export const ReviewPanelMessage = UiSchema.TaggedEnum({
	ChangedFiles: { read: opaque<FilesLiveRead>() },
	ChangedFileSort: { fileSort: FileSort },
	ChangedFileOrder: { ids: opaque<readonly string[]>() },
	ChangedBaselines: { read: opaque<BaselinesLiveRead>() },
	ChangedVersions: { read: opaque<VersionsLiveRead>() },
	ChangedReviewedEntries: { entries: opaque<Marks>() },
	ChangedUnmarkedEntries: { entries: opaque<Marks>() },
	ChangedComparison: { comparison: Comparison },
	ChangedComments: { read: opaque<TaskDiffCommentsRead>() },
	ChangedMembers: { members: opaque<OrgMembersState>() },
	ChangedUserInfo: { userInfo: opaque<UserInfoState>() },
	ChangedSession: { read: opaque<SessionRead>() },
	// The request in `focus` is new, or what it waits for has loaded.
	ReachedFocusRequest: {},
	// The file on screen has changed: it counts as visited.
	ChangedActiveFile: { fileId: Schema.String },
	UpdatedFilter: { filter: Schema.String },
	PickedScope: { scope: Scope },
	PickedComparison: { comparison: Comparison },
	PickedFile: { fileId: Schema.String },
	ClickedToggleFile: { fileId: Schema.String, open: Schema.Boolean },
	ClickedViewed: { fileId: Schema.String, viewed: Schema.Boolean },
	RequestedResolveThread: { rootId: Schema.String },
	RequestedRemoveComment: { commentId: Schema.String },
	RequestedToastShip: { text: Schema.String },
	RequestedToastPatch: { text: Schema.String },
	ClickedSendComments: {},
	SettledSendComments: { ok: Schema.Boolean, toast: Schema.String },
	SettledWriteComments: { toast: Schema.NullOr(Schema.String) },
})

const SetReviewed = Command.make(
	'app/minimalist/SetReviewPanelReviewed',
	{ args: { taskId: Schema.String, file: opaque<TaskDiffFileRowType>(), reviewed: Schema.Boolean } },
	({ taskId, file, reviewed }) => setTaskDiffReviewed(taskId, file, reviewed).pipe(Effect.as(Component.noop)),
)

const SetComparison = Command.make(
	'app/minimalist/SetReviewPanelComparison',
	{ args: { taskId: Schema.String, comparison: Comparison } },
	({ taskId, comparison }) => setTaskDiffComparison(taskId, comparison).pipe(Effect.as(Component.noop)),
)

const ResolveComments = Command.make(
	'app/minimalist/ResolveReviewPanelThreads',
	{ args: { task: opaque<Task>(), identity: opaque<DiffWriteIdentity>(), rootIds: Schema.Array(Schema.String) } },
	({ task, identity, rootIds }) =>
		resolveDiffThreads(task, identity, rootIds).pipe(
			Effect.map((outcome) => ReviewPanelMessage.SettledWriteComments({ toast: outcome.toast })),
		),
)

const RemoveComment = Command.make(
	'app/minimalist/RemoveReviewPanelComment',
	{ args: { commentId: Schema.String } },
	({ commentId }) =>
		deleteDiffComment(commentId).pipe(
			Effect.map((outcome) => ReviewPanelMessage.SettledWriteComments({ toast: outcome.toast })),
		),
)

const SEND_TOASTS = {
	sent: 'Comments sent to the agent',
	queued: 'Comments queued. They send when the agent finishes.',
}
const SEND_FAILED = 'Could not send the comments. They are still open. Try again.'

type ReviewHtml = Html.H<typeof ReviewPanelMessage.Type>

const headerOf = (h: ReviewHtml, props: ReviewPanelProps) => {
	const branch = taskBranch(props.task)
	return h.div.class('phead', 'review-head').children(
		branch
			? h.span
					.class('branch')
					.attr('title', branch)
					.children(Icon(h, 'GitBranch', GitBranch, { class: 'i sm', strokeWidth: 1.6 }), branch)
			: null,
		h.span.class('sp'),
		props.sessionId
			? ShipActions(h, {
					props: { sessionId: props.sessionId },
					onEmit: { RequestedToast: ({ text }) => ReviewPanelMessage.RequestedToastShip({ text }) },
				})
			: null,
	)
}

/**
 * Every change the task made, file by file, with line comments that go to the agent as one message.
 * Comments are saved on the task, so teammates see them and they outlast the panel.
 * It reads the task's diff streams, so `resource` and `visibilityStore` are what the task's `TaskDiffScope` made
 * (`useTaskDiffDatabases()` and `TaskDiffVisibilityStoreProvider`); `dark` is `useMinimalistDark()`. A toast to show
 * comes back as `RequestedToast`. Its view is wrapped in a `display: contents` element: React drew the header and the
 * body as siblings, and a component's view is one node.
 *   ReviewPanel(h, { props: { task, sessionId, focus, resource, visibilityStore, dark }, onEmit: { RequestedToast: ({ text }) => ... } })
 */
export const ReviewPanel = Html.component({
	name: 'MinimalistReviewPanel',
	props: ReviewPanelProps,
	model: ReviewPanelModel,
	message: ReviewPanelMessage,
	events: ReviewPanelEvents,
	restore: false,
}).make({
	init: () => ({
		filesRead: pendingRead(noLiveQueryRead()),
		fileSort: 'path',
		fileOrderIds: NO_ORDER,
		baselinesRead: pendingRead(noLiveQueryRead()),
		versionsRead: pendingRead(noLiveQueryRead()),
		entries: NO_MARKS,
		unmarkedEntries: NO_MARKS,
		comparison: 'since-last-review',
		commentsRead: pendingRead(noLiveQueryRead()),
		members: { membersMap: new Map(), isLoading: true },
		userInfo: {
			dbOrganizationId: undefined,
			userId: undefined,
			commitTrackingEnabled: false,
			prTrackingEnabled: false,
			isLoading: true,
		},
		session: noLiveQueryRead(),
		scope: 'task',
		filter: '',
		selectedFile: null,
		visitedFiles: [],
		folded: {},
		handled: null,
		agent: idleAction,
		sentRootIds: [],
		derive: makeDerive(),
	}),
	update: {
		ChangedFiles: ($, { read }) => $.evolve({ filesRead: read }),
		ChangedFileSort: ($, { fileSort }) => $.evolve({ fileSort }),
		ChangedFileOrder: ($, { ids }) => $.evolve({ fileOrderIds: ids }),
		ChangedBaselines: ($, { read }) => $.evolve({ baselinesRead: read }),
		ChangedVersions: ($, { read }) => $.evolve({ versionsRead: read }),
		ChangedReviewedEntries: ($, { entries }) => $.evolve({ entries }),
		ChangedUnmarkedEntries: ($, { entries }) => $.evolve({ unmarkedEntries: entries }),
		ChangedComparison: ($, { comparison }) => $.evolve({ comparison }),
		ChangedComments: ($, { read }) => $.evolve({ commentsRead: read }),
		ChangedMembers: ($, { members }) => $.evolve({ members }),
		ChangedUserInfo: ($, { userInfo }) => $.evolve({ userInfo }),
		ChangedSession: ($, { read }) => $.evolve({ session: read }),
		ReachedFocusRequest: ($) => {
			const { focus, target, settled } = focusOf($.props, reviewOf($.model, $.props))
			if (focus === $.model.handled || !settled) {
				return $.model
			}
			const handled = $.evolve({ handled: focus })
			return target
				? handled.evolve({
						selectedFile: target.id,
						filter: '',
						scope: 'task',
						folded: (current) => ({ ...current, [target.id]: false }),
					})
				: handled
		},
		ChangedActiveFile: ($, { fileId }) =>
			$.model.visitedFiles.includes(fileId)
				? $.model
				: $.evolve({ visitedFiles: (visited) => [...visited, fileId] }),
		UpdatedFilter: ($, { filter }) => $.evolve({ filter }),
		PickedScope: ($, { scope }) => $.evolve({ scope }),
		PickedComparison: ($, { comparison }) =>
			$.evolve({ comparison }).run(SetComparison.make({ taskId: $.props.task.id, comparison })),
		PickedFile: ($, { fileId }) =>
			$.evolve({ selectedFile: fileId, folded: (current) => ({ ...current, [fileId]: false }) }),
		ClickedToggleFile: ($, { fileId, open }) => $.evolve({ folded: (current) => ({ ...current, [fileId]: open }) }),
		ClickedViewed: ($, { fileId, viewed }) => {
			const file = reviewOf($.model, $.props).files.rows.find((row) => row.id === fileId)
			const folded = $.evolve({ folded: (current) => ({ ...current, [fileId]: viewed }) })
			return file ? folded.run(SetReviewed.make({ taskId: $.props.task.id, file, reviewed: viewed })) : folded
		},
		RequestedResolveThread: ($, { rootId }) =>
			$.run(ResolveComments.make({ task: $.props.task, identity: $.model.userInfo, rootIds: [rootId] })),
		RequestedRemoveComment: ($, { commentId }) => $.run(RemoveComment.make({ commentId })),
		RequestedToastShip: ($, { text }) => $.emit(ReviewPanelEvents.RequestedToast({ text })),
		RequestedToastPatch: ($, { text }) => $.emit(ReviewPanelEvents.RequestedToast({ text })),
		// Sent threads resolve, so the next send and the agent's own comment lookup skip them.
		ClickedSendComments: ($) => {
			if (!canRunAction($.model.agent)) {
				return $.model
			}
			const message = diffCommentsMessage(reviewOf($.model, $.props).threads)
			return $.evolve({ agent: startedAction, sentRootIds: message.rootCommentIds }).run(
				askAgent(
					{
						sessionId: $.props.sessionId,
						text: () => message.text,
						running: runningOf($.model.session),
						toast: SEND_TOASTS,
					},
					({ ok, toast }) => ReviewPanelMessage.SettledSendComments({ ok, toast }),
				),
			)
		},
		SettledSendComments: ($, { ok, toast }) => {
			const text = ok ? toast : SEND_FAILED
			const settled = $.evolve({ agent: settledAction('toast', ok, text) }).emit(
				ReviewPanelEvents.RequestedToast({ text }),
			)
			return ok
				? settled.run(
						ResolveComments.make({
							task: $.props.task,
							identity: $.model.userInfo,
							rootIds: $.model.sentRootIds,
						}),
					)
				: settled
		},
		SettledWriteComments: ($, { toast }) =>
			toast === null ? $.model : $.emit(ReviewPanelEvents.RequestedToast({ text: toast })),
	},
	subscriptions: ({ model, props }) => {
		const { task, resource } = props
		const review = reviewOf(model, props)
		const { activeFile } = selectionOf(model, props, review)
		const { focus, settled } = focusOf(props, review)
		const versionsOpen = resource.versionsStatus === 'ready' && resource.databases.versions !== null
		return [
			...filesSubscriptions<typeof ReviewPanelMessage.Type>(props, {
				files: (read) => ReviewPanelMessage.ChangedFiles({ read }),
				fileSort: (fileSort) => ReviewPanelMessage.ChangedFileSort({ fileSort }),
				fileOrder: (ids) => ReviewPanelMessage.ChangedFileOrder({ ids }),
			}),
			Subscription.make('baselines', [versionsOpen], ([open]) =>
				taskDiffBaselineRowsStream(open ? resource.databases.versions : null).pipe(
					Stream.map((read) => ReviewPanelMessage.ChangedBaselines({ read })),
				),
			),
			Subscription.make('versions', [versionsOpen], ([open]) =>
				taskDiffVersionRowsStream(open ? resource.databases.versions : null).pipe(
					Stream.map((read) => ReviewPanelMessage.ChangedVersions({ read })),
				),
			),
			Subscription.make('reviewed-entries', [task.id], ([taskId]) =>
				taskDiffReviewedEntriesStream(taskId).pipe(
					Stream.map((entries) => ReviewPanelMessage.ChangedReviewedEntries({ entries })),
				),
			),
			Subscription.make('unmarked-entries', [task.id], ([taskId]) =>
				taskDiffUnmarkedEntriesStream(taskId).pipe(
					Stream.map((entries) => ReviewPanelMessage.ChangedUnmarkedEntries({ entries })),
				),
			),
			Subscription.make('comparison', [task.id], ([taskId]) =>
				taskDiffComparisonStream(taskId).pipe(
					Stream.map((comparison) => ReviewPanelMessage.ChangedComparison({ comparison })),
				),
			),
			Subscription.make('comments', [task.id], ([taskId]) =>
				taskDiffCommentsStream(taskId).pipe(Stream.map((read) => ReviewPanelMessage.ChangedComments({ read }))),
			),
			Subscription.make(
				'members',
				orgMembersStream().pipe(Stream.map((members) => ReviewPanelMessage.ChangedMembers({ members }))),
			),
			Subscription.make(
				'user-info',
				userInfoStream().pipe(Stream.map((userInfo) => ReviewPanelMessage.ChangedUserInfo({ userInfo }))),
			),
			Subscription.make('session', [props.sessionId], ([sessionId]) =>
				sessionStream(sessionId).pipe(Stream.map((read) => ReviewPanelMessage.ChangedSession({ read }))),
			),
			// A new link, or the data it waited for, asks the panel to open and scroll to what it names.
			Subscription.make('focus-request', [requestNumber(focus), settled], () =>
				Stream.make(ReviewPanelMessage.ReachedFocusRequest()),
			),
			// The file on screen counts as visited, so its patch stays drawn after you move on.
			Subscription.make('active-file', [activeFile ?? null], ([fileId]) =>
				fileId === null ? Stream.empty : Stream.make(ReviewPanelMessage.ChangedActiveFile({ fileId })),
			),
		]
	},
	view: (h, model) => {
		const { props } = h
		const { task, sessionId, dark } = props
		const review = reviewOf(model, props)
		const { files, versions, threads } = review
		const { shown, activeFile } = selectionOf(model, props, review)
		const { focus, focusThread, target } = focusOf(props, review)
		const { handled, agent, entries, unmarkedEntries } = model
		const header = headerOf(h, props)
		const root = h.div.style({ display: 'contents' })

		// Until the worktree exists there is no diff to load and nothing to commit.
		if (sessionOf(model.session)?.status === 'waiting_for_workspace' && files.rows.length === 0) {
			return root.children(
				h.div.class('empty', 'pad').children('No changes yet. The workspace is still being set up.'),
			)
		}
		if (files.status === 'unavailable') {
			return root.children(
				header,
				h.div
					.class('empty', 'pad')
					.children(
						task.workspace_id || task.workspace_state
							? 'Could not load the changes. The host may be offline. They show up when it reconnects.'
							: 'Review works for tasks in a project or git worktree. This task runs in a plain directory.',
					),
			)
		}
		if (files.status === 'loading') {
			return root.children(header, h.div.class('boot-mark'))
		}
		if (files.rows.length === 0) {
			return root.children(
				header,
				h.div
					.class('empty', 'pad')
					.children('No changes yet. Files the agent edits in this task show up here.'),
			)
		}

		const inSession = files.rows.some((file) => file.sessionId === sessionId)
		const multiSession = new Set(files.rows.map((file) => file.sessionId)).size > 1
		const additions = shown.reduce((sum, file) => sum + file.additions, 0)
		const deletions = shown.reduce((sum, file) => sum + file.deletions, 0)
		const isViewed = (file: TaskDiffFileRowType) =>
			Boolean(file.versionId) && entries[taskDiffFileKey(file)]?.versionId === file.versionId
		const viewedCount = shown.filter(isViewed).length
		// The choice only matters once a file has been reviewed, so it stays out of the way until then.
		const reviewedBefore = Object.keys(entries).length + Object.keys(unmarkedEntries).length > 0
		// The linked thread, marked and scrolled to once everything above it has loaded.
		const focused =
			focus && focusThread && handled === focus ? { rootId: focusThread.root.id, request: focus } : null
		const missing = threads.filter((thread) => thread.placement.status === 'file-missing')
		const countOn = (file: TaskDiffFileRowType) =>
			threads.filter((thread) => 'fileId' in thread.placement && thread.placement.fileId === file.id).length
		const userId = model.userInfo.userId
		const threadCard = (thread: DiffThread, request: PanelFocus | null) =>
			ThreadCard(h, {
				thread,
				focus: request,
				userId,
				onResolve: ReviewPanelMessage.RequestedResolveThread({ rootId: thread.root.id }),
				onRemove: ReviewPanelMessage.RequestedRemoveComment({ commentId: thread.root.id }),
			})
		const focusOfThread = (thread: DiffThread) => (thread.root.id === focused?.rootId ? focused.request : null)

		const patchOf = (file: TaskDiffFileRowType) => {
			const comparison = review.comparisonOf.get(file.id)
			const diff = comparison ? getComparisonDiff(comparison) : null
			const note = patchNote(
				file,
				comparison,
				review.omittedFileIds.has(file.id),
				versions.status === 'loading',
				diff?.hunks.length ?? 0,
			)
			if (note || !comparison || !diff) {
				return [
					h.div.class('rf-note').children(note),
					...fileThreads(threads, file.id).map((thread) => threadCard(thread, focusOfThread(thread))),
				]
			}
			return [
				PatchBody(h, {
					key: file.id,
					props: { task, file, comparison, diff, threads, focused, identity: model.userInfo, dark },
					onEmit: {
						RequestedResolve: ({ rootId }) => ReviewPanelMessage.RequestedResolveThread({ rootId }),
						RequestedRemove: ({ commentId }) => ReviewPanelMessage.RequestedRemoveComment({ commentId }),
						RequestedToast: ({ text }) => ReviewPanelMessage.RequestedToastPatch({ text }),
					},
				}),
			]
		}

		return root.children(
			header,
			h.div.class('review-bar').children(
				h.span.children(
					`${shown.length} ${shown.length === 1 ? 'file' : 'files'} · `,
					h.span.class('add').children(`+${additions}`),
					' ',
					h.span.class('del').children(`−${deletions}`),
					viewedCount > 0 ? h.span.class('muted').children(` · ${viewedCount} viewed`) : null,
				),
				h.span.class('sp'),
				multiSession && inSession
					? Segmented(h, {
							label: 'Which changes',
							value: model.scope,
							options: SCOPES,
							onChange: (scope) => ReviewPanelMessage.PickedScope({ scope }),
						})
					: null,
				reviewedBefore
					? Segmented(h, {
							label: 'Compare files',
							value: model.comparison,
							options: COMPARISONS,
							onChange: (comparison) => ReviewPanelMessage.PickedComparison({ comparison }),
						})
					: null,
				files.rows.length > 5
					? h.input
							.class('filter')
							.attrs({ placeholder: 'Filter files', 'aria-label': 'Filter files' })
							.value(model.filter)
							.on('input', ({ value }) => ReviewPanelMessage.UpdatedFilter({ filter: value }))
					: null,
			),
			focus?.comment && handled === focus && !focusThread
				? h.div.class('rf-note').children('The linked comment is resolved or deleted.')
				: null,
			h.div.class('changes-layout').children(
				ChangedFileTree(h, {
					props: { files: shown, selectedId: activeFile, isViewed, commentCount: countOn },
					onEmit: { Picked: ({ fileId }) => ReviewPanelMessage.PickedFile({ fileId }) },
				}),
				h.div.class('review-files').children(
					shown.map((file) => {
						const viewed = isViewed(file)
						const folded = model.folded[file.id]
						const open =
							folded === undefined
								? !viewed && (file.id === activeFile || shown.length <= FOLD_AFTER)
								: !folded
						return h.div
							.key(file.id)
							.attr('hidden', file.id === activeFile ? undefined : '')
							.children(
								ReviewFile(h, {
									file,
									comparison: review.comparisonOf.get(file.id),
									open,
									viewed,
									commentCount: countOn(file),
									scrollRequest: file === target && !focusThread ? handled : null,
									onToggle: ReviewPanelMessage.ClickedToggleFile({ fileId: file.id, open }),
									onViewed: ReviewPanelMessage.ClickedViewed({ fileId: file.id, viewed: !viewed }),
									children: [
										open || model.visitedFiles.includes(file.id) || file.id === activeFile
											? h.div.attr('hidden', open ? undefined : '').children(patchOf(file))
											: null,
									],
								}),
							)
					}),
					shown.length === 0 ? h.div.class('empty', 'pad').children('No files match.') : null,
					missing.length > 0
						? h.section
								.class('rf')
								.attr('aria-label', 'Comments on files with no changes now')
								.children(
									h.div.class('hunk').children('Comments on files with no changes now'),
									missing.map((thread) =>
										threadCard(thread, thread === focusThread ? (focused?.request ?? null) : null),
									),
								)
						: null,
				),
			),
			threads.length > 0
				? h.div.class('review-send').children(
						Icon(h, 'MessageSquare', MessageSquare, { class: 'i sm', strokeWidth: 1.6 }),
						plural(threads.length, 'open comment'),
						h.span.class('sp'),
						h.button
							.attrs({ type: 'button' })
							.class('btn', 'primary')
							.disabled(!sessionId || agent.pending)
							.on('click', ReviewPanelMessage.ClickedSendComments())
							.children(runningOf(model.session) ? 'Queue for the agent' : 'Send to agent'),
					)
				: null,
		)
	},
})

// -- Totals ----------------------------------------------------------------------------------------------------------

/**
 * `useDiffTotals(task)`: lines added and removed across the task's changed files, or null before any file changes.
 * Pass `taskDiffFilesResult(...).rows` (see `useTaskDiffFiles.ui`); `DiffStat` is `+added −removed` on a button that opens Review.
 */
export const diffTotalsOf = (rows: readonly TaskDiffFileRowType[]): { added: number; removed: number } | null =>
	rows.length === 0
		? null
		: {
				added: rows.reduce((sum, file) => sum + file.additions, 0),
				removed: rows.reduce((sum, file) => sum + file.deletions, 0),
			}

const DiffStatProps = Schema.Struct({
	task: opaque<Task>(),
	resource: opaque<TaskDiffResource>(),
	visibilityStore: TaskDiffVisibilityStoreSchema,
})

export const DiffStatEvents = UiSchema.TaggedEnum({ RequestedOpen: {} })
export type DiffStatEvents = typeof DiffStatEvents.Type

const DiffStatMessage = UiSchema.TaggedEnum({
	ChangedFiles: { read: opaque<FilesLiveRead>() },
	ChangedFileSort: { fileSort: FileSort },
	ChangedFileOrder: { ids: opaque<readonly string[]>() },
	ClickedStat: {},
})

/**
 * The task's total change as +N −M; opens Review. Hidden until there is a change.
 *   DiffStat(h, { props: { task, resource, visibilityStore }, onEmit: { RequestedOpen: () => ... } })
 */
export const DiffStat = Html.component({
	name: 'MinimalistDiffStat',
	props: DiffStatProps,
	model: Schema.Struct({
		filesRead: opaque<FilesLiveRead>(),
		fileSort: FileSort,
		fileOrderIds: opaque<readonly string[]>(),
	}),
	message: DiffStatMessage,
	events: DiffStatEvents,
	restore: false,
}).make({
	init: () => ({ filesRead: pendingRead(noLiveQueryRead()), fileSort: 'path', fileOrderIds: NO_ORDER }),
	update: {
		ChangedFiles: ($, { read }) => $.evolve({ filesRead: read }),
		ChangedFileSort: ($, { fileSort }) => $.evolve({ fileSort }),
		ChangedFileOrder: ($, { ids }) => $.evolve({ fileOrderIds: ids }),
		ClickedStat: ($) => $.emit(DiffStatEvents.RequestedOpen()),
	},
	subscriptions: ({ props }) =>
		filesSubscriptions<typeof DiffStatMessage.Type>(props, {
			files: (read) => DiffStatMessage.ChangedFiles({ read }),
			fileSort: (fileSort) => DiffStatMessage.ChangedFileSort({ fileSort }),
			fileOrder: (ids) => DiffStatMessage.ChangedFileOrder({ ids }),
		}),
	view: (h, model) => {
		const { task, resource } = h.props
		const { rows } = taskDiffFilesResult({
			taskId: task.id,
			organizationId: task.organization_id,
			workspaceId: task.workspace_id ?? null,
			workspaceState: task.workspace_state ?? null,
			filesStatus: resource.filesStatus,
			filesError: resource.filesError,
			streamRows: model.filesRead.data,
			fileSort: model.fileSort,
			fileOrderIds: model.fileOrderIds,
		})
		const totals = diffTotalsOf(rows)
		if (totals === null) {
			return h.text('')
		}
		const { added, removed } = totals
		return h.button
			.attrs({
				type: 'button',
				title: 'Review changes',
				'aria-label': `Review changes: ${added} lines added, ${removed} removed`,
			})
			.class('diffstat')
			.on('click', DiffStatMessage.ClickedStat())
			.children(h.span.class('add').children(`+${added}`), h.span.class('del').children(`−${removed}`))
	},
})
