import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Session } from '@humanlayer/db/tables/sessions'
import type { Task } from '@humanlayer/db/tables/tasks'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Queue, Schema, Stream } from 'effect'
import {
	Copy,
	FileDiff,
	FileText,
	GitPullRequest,
	Image as ImageIcon,
	PanelLeftClose,
	Pencil,
	Plus,
	SkipForward,
	SquareArrowOutUpRight,
	SquareTerminal,
} from 'lucide'

import type { TaskDiffResource } from '@/components/diffs/task-diff-context'
import { TaskDiffProvider } from '@/components/diffs/task-diff-context.ui'
import { TaskDiffVisibilityStoreProvider } from '@/components/diffs/TaskDiffScope.ui'
import { groupChecks } from '@/components/github/check-groups'
import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { readApi } from '@/effect-ui/query.ui'
import { hrefOf, navigate, pathnameStream, readRouter, searchParamStream } from '@/effect-ui/router.ui'
import { taskDiffFilesResult } from '@/hooks/diffs/useTaskDiffFiles.ui'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { type PrStatusStreamResult, NO_CHECKS } from '@/hooks/session-detail/usePrStatusStream'
import { prStatusStreamKey, prStatusStreamOfKey } from '@/hooks/session-detail/usePrStatusStream.ui'
import { type EditorType, useSettingsStore } from '@/hooks/stores/settingsStore'
import { TaskDiffVisibilityStoreSchema } from '@/hooks/stores/taskDiffVisibilityStore.ui'
import { useUnreadStore } from '@/hooks/stores/unreadStore'
import { openInEditor } from '@/integrations/desktop/editor'
import { isPtyAvailable } from '@/integrations/desktop/pty'
import { artifactName, isImageArtifact, isListedArtifact, isPromptArtifact } from '@/minimalist/lib/artifacts'
import { autoAdvanceFlags, HAND_OFFS } from '@/minimalist/lib/auto-advance'
import {
	type AutoAdvanceRead,
	autoAdvanceOf,
	noAutoAdvanceRead,
	taskAutoAdvanceStream,
	toggleAutoAdvance,
} from '@/minimalist/lib/auto-advance.ui'
import { canReview } from '@/minimalist/lib/data'
import { artifactsOfTaskStream, taskOf, taskRowStream, taskSessionsStream } from '@/minimalist/lib/data.ui'
import { phaseOf } from '@/minimalist/lib/phases'
import { pullRequestBadge } from '@/minimalist/lib/pull-requests'
import { type TaskPullRequest, taskPullRequestStream } from '@/minimalist/lib/pull-requests.ui'
import { sessionName } from '@/minimalist/lib/session-name'
import { shortcutHint } from '@/minimalist/lib/shortcuts'
import { isBusy, statusAnnouncement } from '@/minimalist/lib/status'
import type { TaskNavigationSearch } from '@/minimalist/lib/task-navigation'
import { openTaskTab, selectTaskSession, taskNavigationSearchStream } from '@/minimalist/lib/task-navigation.ui'
import { taskTerminalOf } from '@/minimalist/lib/terminal'
import { taskTerminalStream, toggleTaskTerminalEffect } from '@/minimalist/lib/terminal.ui'
import type { PanelTab } from '@/minimalist/lib/thread-panel'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'
import { copyText } from '@/minimalist/lib/use-copy.ui'

import { ResizeHandle } from './ResizeHandle.ui'
import { diffTotalsOf, filesSubscriptions } from './ReviewPanel.ui'
import { WiredTaskDetails } from './TaskDetails.ui'
import type { SessionDialog } from './TaskNavMenus'
import { ArtifactRowMenu, SessionRowDialog, SessionRowMenu } from './TaskNavMenus.ui'

type TaskRead = Stream.Success<ReturnType<typeof taskRowStream>>
type SessionsRead = Stream.Success<ReturnType<typeof taskSessionsStream>>
type FilesLiveRead = Stream.Success<
	ReturnType<typeof import('@/hooks/diffs/useTaskDiffFiles.ui').taskDiffFileRowsStream>
>

const OPEN_IN_EDITOR_FAILED =
	'Could not open the folder in your editor. Check that it is installed and the folder still exists.'
const AUTO_ADVANCE_FAILED = 'Could not change auto-advance. Try again.'
const RENAME_FAILED = 'Could not rename the task. Your text is still here. Try again.'

const isPlainLeftClick = (click: {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}) => click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

// -- Commands ----------------------------------------------------------------------------------------------------------

// `useTaskNavigation(...).open(tab)`; the search is the latest `taskNavigationSearchStream()` value.
const OpenTaskTab = Command.make(
	'app/minimalist/OpenTaskNavTab',
	{
		args: {
			taskId: Schema.String,
			sessionId: Schema.NullOr(Schema.String),
			search: opaque<TaskNavigationSearch>(),
			tab: opaque<PanelTab>(),
		},
	},
	({ taskId, sessionId, search, tab }) =>
		openTaskTab({ taskId, sessionId: sessionId ?? undefined, search, tab }).pipe(Effect.as(Component.noop)),
)

// `useTaskNavigation(session.task_id, selectedSessionId).selectSession(id)`.
const SelectTaskSession = Command.make(
	'app/minimalist/SelectTaskNavSession',
	{ args: { taskId: Schema.NullOr(Schema.String), sessionId: Schema.String } },
	({ taskId, sessionId }) => selectTaskSession(taskId, sessionId).pipe(Effect.as(Component.noop)),
)

const GoToNewSession = Command.make(
	'app/minimalist/GoToNewTaskNavSession',
	{ args: { taskId: Schema.String } },
	({ taskId }) => navigate({ to: '/', search: { task: taskId } }).pipe(Effect.as(Component.noop)),
)

// -- The task name -----------------------------------------------------------------------------------------------------

const TaskTitleEditorMessage = UiSchema.TaggedEnum({
	UpdatedValue: { value: Schema.String },
	// Enter and leaving the field both ask to save.
	RequestedSave: {},
	PressedEscape: {},
	SucceededUpdateTaskName: {},
	FailedUpdateTaskName: {},
})

const TaskTitleEditorEvents = UiSchema.TaggedEnum({ Finished: {} })

const UpdateTaskName = Command.make(
	'app/minimalist/UpdateTaskNavName',
	{ args: { taskId: Schema.String, name: Schema.String } },
	({ taskId, name }) =>
		Effect.tryPromise(() => readApi().client.tasks.update({ taskId, name })).pipe(
			Effect.match({
				onSuccess: () => TaskTitleEditorMessage.SucceededUpdateTaskName(),
				onFailure: () => TaskTitleEditorMessage.FailedUpdateTaskName(),
			}),
		),
)

// The field takes focus with the caret at its end, as `autoFocus` and the `onFocus` handler did. Escape cancels: the React
// handler also stopped it from reaching the window, so the press is heard here, at the field, where it can be stopped.
const TrackTitleField = Mount.makeStream('TrackTitleField', {}, (field: HTMLTextAreaElement) =>
	Stream.callback<void>(
		Effect.fnUntraced(function* (queue) {
			yield* Effect.acquireRelease(
				Effect.sync(() => {
					field.focus()
					const end = field.value.length
					field.setSelectionRange(end, end)
					const onKeyDown = (event: KeyboardEvent) => {
						if (event.key === 'Escape') {
							event.preventDefault()
							event.stopPropagation()
							Queue.offerUnsafe(queue, undefined)
						}
					}
					field.addEventListener('keydown', onKeyDown)
					return onKeyDown
				}),
				(onKeyDown) => Effect.sync(() => field.removeEventListener('keydown', onKeyDown)),
			)
		}),
	),
)

/** The task name as a field that wraps like the title: Enter or leaving the field saves, Escape cancels. */
const TaskTitleEditor = Html.component({
	name: 'TaskNavTitleEditor',
	props: Schema.Struct({ taskId: Schema.String, name: Schema.String }),
	model: Schema.Struct({ value: Schema.String, saving: Schema.Boolean, started: Schema.Boolean }),
	message: TaskTitleEditorMessage,
	events: TaskTitleEditorEvents,
	restore: false,
}).make({
	init: ({ props }) => ({ value: props.name, saving: false, started: false }),
	update: {
		UpdatedValue: ($, { value }) => $.evolve({ value }),
		// Enter and the blur that follows can both ask to save: the second finds `started` set.
		RequestedSave: ($) => {
			const next = $.model.value.trim()
			if ($.model.started) {
				return $.model
			}
			if (!next || next === $.props.name) {
				return $.emit(TaskTitleEditorEvents.Finished())
			}
			return $.evolve({ started: true, saving: true }).run(
				UpdateTaskName.make({ taskId: $.props.taskId, name: next }),
			)
		},
		PressedEscape: ($) => $.emit(TaskTitleEditorEvents.Finished()),
		SucceededUpdateTaskName: ($) => $.emit(TaskTitleEditorEvents.Finished()),
		FailedUpdateTaskName: ($) =>
			$.evolve({ started: false, saving: false }).send(
				UiProvider,
				UiStateMessage.ShowedToast({ text: RENAME_FAILED }),
			),
	},
	view: (h, model) =>
		h.div.class('task-title').children(
			h.textarea
				.class('task-title-input')
				.attrs({ 'aria-label': 'Task name', rows: '1' })
				.value(model.value)
				.disabled(model.saving)
				.on('input', ({ value }) => TaskTitleEditorMessage.UpdatedValue({ value: value.replace(/\n/g, ' ') }))
				.on('blur', TaskTitleEditorMessage.RequestedSave())
				.on('keydown', ({ key }) => (key === 'Enter' ? TaskTitleEditorMessage.RequestedSave() : undefined), {
					preventDefault: true,
				})
				.onMount(TrackTitleField({}).pipe(Mount.map(() => TaskTitleEditorMessage.PressedEscape()))),
		),
})

const TaskTitleMessage = UiSchema.TaggedEnum({
	ChangedName: { name: Schema.NullOr(Schema.String) },
	ClickedRename: {},
	FinishedTitleEditor: {},
})

/**
 * The task name with a pencil after it. The pencil sticks to the last word so it never wraps onto a line of its own, and
 * opens the name for editing in place.
 */
const WiredTaskTitle = Html.component({
	name: 'WiredTaskTitle',
	props: Schema.Struct({ taskId: Schema.String }),
	model: Schema.Struct({ name: Schema.NullOr(Schema.String), editing: Schema.Boolean }),
	message: TaskTitleMessage,
	restore: false,
}).make({
	init: () => ({ name: null, editing: false }),
	update: {
		ChangedName: ($, { name }) => $.evolve({ name }),
		ClickedRename: ($) => $.evolve({ editing: true }),
		FinishedTitleEditor: ($) => $.evolve({ editing: false }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('task-name', [props.taskId], ([taskId]) =>
			taskRowStream(taskId).pipe(
				Stream.map((read) => {
					const task = read.data?.[0]
					return TaskTitleMessage.ChangedName({ name: task ? (task.name ?? '') : null })
				}),
			),
		),
	],
	view: (h, { name, editing }) => {
		if (name === null) {
			return h.text('')
		}
		if (editing) {
			return TaskTitleEditor(h, {
				props: { taskId: h.props.taskId, name },
				onEmit: { Finished: () => TaskTitleMessage.FinishedTitleEditor() },
			})
		}
		const words = name.split(' ')
		const last = words.pop() ?? ''
		return h.div.class('task-title').children(
			h.h1.attr('aria-label', name).children(
				words.length > 0 ? `${words.join(' ')} ` : null,
				h.span.class('task-title-end').children(
					last,
					h.button
						.attrs({ type: 'button', 'aria-label': 'Rename task', title: 'Rename task' })
						.class('iconbtn task-rename')
						.on('click', TaskTitleMessage.ClickedRename())
						.children(Icon(h, 'Pencil', Pencil, { class: 'i sm' })),
				),
			),
		)
	},
})

// -- Quick actions under the title -------------------------------------------------------------------------------------

type TaskTerminal = Stream.Success<ReturnType<typeof taskTerminalStream>>

const ToolsMessage = UiSchema.TaggedEnum({
	ChangedTerminal: { terminal: opaque<TaskTerminal>() },
	ChangedAutoAdvance: { read: opaque<AutoAdvanceRead>() },
	ChangedEditor: { editor: opaque<EditorType>() },
	ClickedAutoAdvance: {},
	ClickedTerminal: {},
	ClickedOpenInEditor: {},
	ClickedCopyDirectory: {},
	FailedToggleAutoAdvance: {},
	FailedOpenInEditor: {},
})

const ToggleAutoAdvance = Command.make(
	'app/minimalist/ToggleTaskNavAutoAdvance',
	{ args: { read: opaque<AutoAdvanceRead>() } },
	({ read }) =>
		toggleAutoAdvance(read).pipe(
			Effect.match({
				onSuccess: () => Component.noop,
				onFailure: () => ToolsMessage.FailedToggleAutoAdvance(),
			}),
		),
)

const ToggleTerminal = Command.make(
	'app/minimalist/ToggleTaskNavTerminal',
	{ args: { taskId: Schema.String, terminal: opaque<TaskTerminal>() } },
	({ taskId, terminal }) => toggleTaskTerminalEffect(taskId, terminal).pipe(Effect.as(Component.noop)),
)

const OpenDirectoryInEditor = Command.make(
	'app/minimalist/OpenTaskNavInEditor',
	{ args: { directory: Schema.String, editor: opaque<EditorType>() } },
	({ directory, editor }) =>
		Effect.tryPromise(() => openInEditor({ path: directory, editor: editor === 'system' ? null : editor })).pipe(
			Effect.match({ onSuccess: () => Component.noop, onFailure: () => ToolsMessage.FailedOpenInEditor() }),
		),
)

const CopyDirectory = Command.make(
	'app/minimalist/CopyTaskNavDirectory',
	{ args: { directory: Schema.String } },
	({ directory }) =>
		Effect.sync(() => copyText(directory, 'Path copied', 'Could not copy the path. Try again.')).pipe(
			Effect.as(Component.noop),
		),
)

// The hand-offs the auto-advance switch sets, as `useTaskAutoAdvance(taskId).handOffs` listed them.
const handOffsOf = (task: Task | null): string[] =>
	task ? autoAdvanceFlags(task).map((flag) => HAND_OFFS[flag](task.workflow_type === 'prd_tdd')) : []

/** Quick task actions under the title: auto-advance, and tools for the working directory. */
const WiredTaskTools = Html.component({
	name: 'WiredTaskTools',
	props: Schema.Struct({ taskId: Schema.String }),
	model: Schema.Struct({
		terminal: opaque<TaskTerminal>(),
		autoAdvance: opaque<AutoAdvanceRead>(),
		editor: opaque<EditorType>(),
	}),
	message: ToolsMessage,
	restore: false,
}).make({
	init: ({ props }) => ({
		terminal: taskTerminalOf({ taskId: props.taskId, task: null, sessions: [], localHostId: null, stored: false }),
		autoAdvance: noAutoAdvanceRead,
		editor: useSettingsStore.getState().defaultEditor,
	}),
	update: {
		ChangedTerminal: ($, { terminal }) => $.evolve({ terminal }),
		ChangedAutoAdvance: ($, { read }) => $.evolve({ autoAdvance: read }),
		ChangedEditor: ($, { editor }) => $.evolve({ editor }),
		ClickedAutoAdvance: ($) => $.run(ToggleAutoAdvance.make({ read: $.model.autoAdvance })),
		ClickedTerminal: ($) => $.run(ToggleTerminal.make({ taskId: $.props.taskId, terminal: $.model.terminal })),
		ClickedOpenInEditor: ($) => {
			const { directory } = $.model.terminal
			return directory ? $.run(OpenDirectoryInEditor.make({ directory, editor: $.model.editor })) : $.model
		},
		ClickedCopyDirectory: ($) => {
			const { directory } = $.model.terminal
			return directory ? $.run(CopyDirectory.make({ directory })) : $.model
		},
		FailedToggleAutoAdvance: ($) => $.send(UiProvider, UiStateMessage.ShowedToast({ text: AUTO_ADVANCE_FAILED })),
		FailedOpenInEditor: ($) => $.send(UiProvider, UiStateMessage.ShowedToast({ text: OPEN_IN_EDITOR_FAILED })),
	},
	subscriptions: ({ props }) => [
		Subscription.make('terminal', [props.taskId], ([taskId]) =>
			taskTerminalStream(taskId).pipe(Stream.map((terminal) => ToolsMessage.ChangedTerminal({ terminal }))),
		),
		Subscription.make('auto-advance', [props.taskId], ([taskId]) =>
			taskAutoAdvanceStream(taskId).pipe(Stream.map((read) => ToolsMessage.ChangedAutoAdvance({ read }))),
		),
		Subscription.make(
			'editor',
			zustandStream(useSettingsStore, (state) => state.defaultEditor).pipe(
				Stream.map((editor) => ToolsMessage.ChangedEditor({ editor })),
			),
		),
	],
	view: (h, model) => {
		const { terminal, autoAdvance } = model
		const { directory } = terminal
		const advance = autoAdvanceOf(autoAdvance)
		if (!directory && !advance.available) {
			return h.text('')
		}
		return h.div
			.class('task-nav-tools')
			.attrs({ role: 'toolbar', 'aria-label': 'Task tools' })
			.children(
				advance.available
					? h.button
							.key('auto-advance')
							.attrs({
								type: 'button',
								'aria-label': 'Auto-advance',
								'aria-pressed': String(advance.on),
								title: `Auto-advance ${advance.on ? 'on' : 'off'}: ${handOffsOf(autoAdvance.task).join(', ')}`,
							})
							.class(`iconbtn auto-advance${advance.on ? ' on' : ''}`)
							.on('click', ToolsMessage.ClickedAutoAdvance())
							.children(
								Icon(h, 'SkipForward', SkipForward, { class: 'i', strokeWidth: 1.6 }).attr(
									'fill',
									'currentColor',
								),
							)
					: null,
				directory && isPtyAvailable()
					? h.button
							.key('terminal')
							.attrs({
								type: 'button',
								'aria-label': terminal.open ? 'Hide terminal' : 'Show terminal',
								'aria-pressed': String(terminal.open),
								title: `${terminal.open ? 'Hide' : 'Show'} terminal ${shortcutHint('terminal')}`,
							})
							.class(`iconbtn${terminal.open ? ' on' : ''}`)
							.on('click', ToolsMessage.ClickedTerminal())
							.children(Icon(h, 'SquareTerminal', SquareTerminal, { class: 'i', strokeWidth: 1.6 }))
					: null,
				directory && !terminal.blocked
					? h.button
							.key('open-in-editor')
							.attrs({ type: 'button', 'aria-label': 'Open in editor', title: 'Open in editor' })
							.class('iconbtn')
							.on('click', ToolsMessage.ClickedOpenInEditor())
							.children(
								Icon(h, 'SquareArrowOutUpRight', SquareArrowOutUpRight, {
									class: 'i',
									strokeWidth: 1.6,
								}),
							)
					: null,
				directory
					? h.button
							.key('copy-directory')
							.attrs({
								type: 'button',
								'aria-label': 'Copy working directory',
								title: 'Copy working directory',
							})
							.class('iconbtn')
							.on('click', ToolsMessage.ClickedCopyDirectory())
							.children(Icon(h, 'Copy', Copy, { class: 'i', strokeWidth: 1.6 }))
					: null,
			)
	},
})

// -- The task's change totals ------------------------------------------------------------------------------------------

const DiffTotalsMessage = UiSchema.TaggedEnum({
	ChangedFiles: { read: opaque<FilesLiveRead>() },
	ChangedFileSort: { fileSort: Schema.Literals(['path', 'recent']) },
	ChangedFileOrder: { ids: opaque<readonly string[]>() },
})

const NO_ORDER: readonly string[] = []

/** Lines added and removed across the task's changed files; nothing until a file changes. Reads the task's diff scope. */
const DiffTotals = Html.component({
	name: 'TaskNavDiffTotals',
	props: Schema.Struct({
		task: opaque<Task>(),
		resource: opaque<TaskDiffResource>(),
		visibilityStore: TaskDiffVisibilityStoreSchema,
	}),
	model: Schema.Struct({
		filesRead: opaque<FilesLiveRead>(),
		fileSort: Schema.Literals(['path', 'recent']),
		fileOrderIds: opaque<readonly string[]>(),
	}),
	message: DiffTotalsMessage,
	restore: false,
}).make({
	init: () => ({
		filesRead: { ...noLiveQueryRead(), isReady: false, isLoading: true },
		fileSort: 'path',
		fileOrderIds: NO_ORDER,
	}),
	update: {
		ChangedFiles: ($, { read }) => $.evolve({ filesRead: read }),
		ChangedFileSort: ($, { fileSort }) => $.evolve({ fileSort }),
		ChangedFileOrder: ($, { ids }) => $.evolve({ fileOrderIds: ids }),
	},
	subscriptions: ({ props }) =>
		filesSubscriptions<typeof DiffTotalsMessage.Type>(props, {
			files: (read) => DiffTotalsMessage.ChangedFiles({ read }),
			fileSort: (fileSort) => DiffTotalsMessage.ChangedFileSort({ fileSort }),
			fileOrder: (ids) => DiffTotalsMessage.ChangedFileOrder({ ids }),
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
		return h.span
			.class('meta diff-totals')
			.children(
				h.span.class('add').children('+', String(totals.added)),
				h.span.class('del').children('−', String(totals.removed)),
				h.span.class('sr-only').children(`, ${totals.added} lines added, ${totals.removed} removed`),
			)
	},
})

// -- The pull request row ----------------------------------------------------------------------------------------------

type TaskBranch = NonNullable<TaskPullRequest['branch']>

const PullRequestBadgeMessage = UiSchema.TaggedEnum({ ChangedPrStatus: { prStatus: opaque<PrStatusStreamResult>() } })

/** The PR's most urgent state, beside its number. */
const WiredPullRequestBadge = Html.component({
	name: 'WiredPullRequestBadge',
	props: Schema.Struct({ taskId: Schema.String, branch: opaque<TaskBranch>() }),
	model: Schema.Struct({ prStatus: Schema.NullOr(opaque<PrStatusStreamResult>()) }),
	message: PullRequestBadgeMessage,
	restore: false,
}).make({
	init: () => ({ prStatus: null }),
	update: { ChangedPrStatus: ($, { prStatus }) => $.evolve({ prStatus }) },
	subscriptions: ({ props }) => [
		Subscription.make(
			'pr-status',
			[
				prStatusStreamKey({
					scope: { taskId: props.taskId },
					repoFullName: props.branch.repoFullName,
					branch: props.branch.branch,
				}),
			],
			([key]) =>
				prStatusStreamOfKey(key).pipe(
					Stream.map((prStatus) => PullRequestBadgeMessage.ChangedPrStatus({ prStatus })),
				),
		),
	],
	view: (h, { prStatus }) => {
		const { branch } = h.props
		const pr = prStatus?.pullRequest ?? branch.pullRequest
		if (!pr) {
			return h.text('')
		}
		const badge = pullRequestBadge(pr, groupChecks(prStatus?.checks ?? NO_CHECKS))
		return h.span.class(`meta ${badge.tone}`).children(h.span.class('sr-only').children(', '), badge.label)
	},
})

const PullRequestRowMessage = UiSchema.TaggedEnum({
	ChangedPullRequest: { pullRequest: opaque<TaskPullRequest>() },
	ClickedPullRequest: {},
})

/** Opens the PR panel. Shows the PR's number and its most urgent state once the task has a PR. */
const WiredPullRequestRow = Html.component({
	name: 'WiredPullRequestRow',
	props: Schema.Struct({
		taskId: Schema.String,
		sessionId: Schema.optional(Schema.String),
		search: opaque<TaskNavigationSearch>(),
	}),
	model: Schema.Struct({ pullRequest: opaque<TaskPullRequest>() }),
	message: PullRequestRowMessage,
	restore: false,
	reads: { ui: UiProvider },
}).make({
	init: () => ({ pullRequest: { branch: null, isLoading: false, failed: false, retrying: false } }),
	update: {
		ChangedPullRequest: ($, { pullRequest }) => $.evolve({ pullRequest }),
		ClickedPullRequest: ($) => {
			const { taskId, sessionId, search } = $.props
			const opened = $.run(OpenTaskTab.make({ taskId, sessionId: sessionId ?? null, search, tab: 'pr' }))
			const shown = $.reads.ui.panelOpen ? opened : opened.send(UiProvider, UiStateMessage.ToggledPanel())
			return shown.send(UiProvider, UiStateMessage.RequestedTaskSidebarCloseOnNarrow())
		},
	},
	subscriptions: ({ props }) => [
		Subscription.make('task-pull-request', [props.taskId], ([taskId]) =>
			taskPullRequestStream(taskId).pipe(
				Stream.map((pullRequest) => PullRequestRowMessage.ChangedPullRequest({ pullRequest })),
			),
		),
	],
	view: (h, { pullRequest }) => {
		const { taskId, search } = h.props
		const { branch } = pullRequest
		const pr = branch?.pullRequest
		return h.button
			.attrs({ type: 'button', 'aria-pressed': String(Boolean(search.pr)) })
			.attr('title', pr ? `${pr.title} · #${pr.number}` : undefined)
			.class(`row${search.pr ? ' sel' : ''}`)
			.on('click', PullRequestRowMessage.ClickedPullRequest())
			.children(
				Icon(h, 'GitPullRequest', GitPullRequest, { class: 'i', strokeWidth: 1.6 }),
				h.span.class('t').children(pr ? `Pull request #${pr.number}` : 'Pull requests'),
				branch && pr ? WiredPullRequestBadge(h, { props: { taskId, branch } }) : null,
			)
	},
})

// -- The navigation ----------------------------------------------------------------------------------------------------

const SessionDialogName = Schema.Literals(['rename', 'share'])

const NavigationMessage = UiSchema.TaggedEnum({
	ChangedTask: { read: opaque<TaskRead>() },
	ChangedSessions: { read: opaque<SessionsRead>() },
	ChangedArtifacts: { artifacts: opaque<TaskArtifact[]>() },
	ChangedSearch: { search: opaque<TaskNavigationSearch>() },
	ChangedPathname: { pathname: Schema.String },
	ChangedSearchTask: { searchTask: Schema.NullOr(Schema.String) },
	ChangedUnread: { unread: opaque<ReadonlySet<string>>() },
	ClickedCloseNavigation: {},
	ClickedNewSessionLink: {},
	ClickedArchivedSessions: {},
	ClickedSessionRow: { sessionId: Schema.String },
	RightClickedSessionRow: { sessionId: Schema.String },
	RequestedCloseSessionMenu: {},
	RequestedSessionDialog: { sessionId: Schema.String, dialog: SessionDialogName },
	RequestedCloseSessionDialog: {},
	RequestedToastSessionDialog: { text: Schema.String },
	ClickedArtifactRow: { artifactId: Schema.String },
	RightClickedArtifactRow: { artifactId: Schema.String },
	RequestedCloseArtifactMenu: {},
	ClickedChanges: {},
	RequestedToastTaskDetails: { text: Schema.String },
})
type Message = typeof NavigationMessage.Type

const SessionMark = <Msg>(
	h: Html.H<Msg>,
	input: { readonly status: Session['status']; readonly unread: boolean; readonly phase: string | null },
) => {
	if (isBusy(input.status)) {
		return h.span.class('spin')
	}
	if (input.status === 'needs_approval') {
		return h.span.class('dot warn')
	}
	if (input.status === 'failed' || input.status === 'lost') {
		return h.span.class('dot err')
	}
	if (input.unread) {
		return h.span.class('dot')
	}
	return h.span.class('meta').children(input.phase)
}

// A session's row, then its menu and its dialog while they are open: React drew them as siblings of the row.
const sessionRows = (
	h: Html.H<Message>,
	input: {
		readonly session: Session
		readonly selectedSessionId: string | undefined
		readonly search: TaskNavigationSearch
		readonly unread: boolean
		readonly menu: boolean
		readonly dialog: SessionDialog | null
	},
) => {
	const { session, selectedSessionId, search, unread, menu, dialog } = input
	const sessionId = session.id
	const main =
		sessionId === selectedSessionId &&
		!search.artifactId &&
		!search.view &&
		!search.diffFileId &&
		!search.diffCommentId
	const companion = sessionId === selectedSessionId && Boolean(search.artifactId) && !search.pr
	const name = sessionName(session)
	const anchorId = h.id('session-row', sessionId)
	return [
		h.button
			.key(sessionId)
			.attrs({
				id: anchorId,
				type: 'button',
				title: `${name} · ${statusAnnouncement(session.status)}${companion ? ' · Open in right panel' : ''}`,
			})
			.attr('aria-current', main ? 'page' : undefined)
			.class(
				[
					'row',
					main ? 'sel' : '',
					companion ? 'companion' : '',
					unread ? 'unread' : '',
					session.archived ? 'archived' : '',
				]
					.filter(Boolean)
					.join(' '),
			)
			.on('contextmenu', NavigationMessage.RightClickedSessionRow({ sessionId }), { preventDefault: true })
			.on('click', NavigationMessage.ClickedSessionRow({ sessionId }))
			.children(
				h.span.class('t').children(name),
				h.span
					.class('sr-only')
					.children(
						', ',
						statusAnnouncement(session.status),
						companion ? ', open in right panel' : '',
						unread ? ', unread' : '',
					),
				SessionMark(h, { status: session.status, unread, phase: phaseOf(session) }),
			),
		menu
			? SessionRowMenu(h, {
					props: { anchorId, session, selected: sessionId === selectedSessionId },
					onEmit: {
						RequestedClose: () => NavigationMessage.RequestedCloseSessionMenu(),
						RequestedDialog: ({ dialog: next }) =>
							NavigationMessage.RequestedSessionDialog({ sessionId, dialog: next }),
					},
				})
			: null,
		dialog
			? SessionRowDialog(h, {
					dialog,
					session,
					onClose: NavigationMessage.RequestedCloseSessionDialog(),
					onToast: (text) => NavigationMessage.RequestedToastSessionDialog({ text }),
				})
			: null,
	]
}

// An artifact in the outline: click opens it beside the thread, right-click opens its menu.
const artifactRows = (
	h: Html.H<Message>,
	input: { readonly artifact: TaskArtifact; readonly selected: boolean; readonly menu: boolean },
) => {
	const { artifact, selected, menu } = input
	const anchorId = h.id('artifact-row', artifact.id)
	return [
		h.button
			.key(artifact.id)
			.attrs({ id: anchorId, type: 'button', title: artifact.file_name })
			.attr('aria-current', selected ? 'page' : undefined)
			.class(`row${selected ? ' sel' : ''}`)
			.on('click', NavigationMessage.ClickedArtifactRow({ artifactId: artifact.id }))
			.on('contextmenu', NavigationMessage.RightClickedArtifactRow({ artifactId: artifact.id }), {
				preventDefault: true,
			})
			.children(
				isImageArtifact(artifact)
					? Icon(h, 'Image', ImageIcon, { class: 'i', strokeWidth: 1.6 })
					: Icon(h, 'FileText', FileText, { class: 'i', strokeWidth: 1.6 }),
				h.span.class('t').children(artifactName(artifact.file_name)),
			),
		menu
			? ArtifactRowMenu(h, {
					props: { anchorId, artifact },
					onEmit: { RequestedClose: () => NavigationMessage.RequestedCloseArtifactMenu() },
				})
			: null,
	]
}

/**
 * The task's navigation: its name, quick tools and details, then its sessions (newest first, archived ones behind a
 * button), its documents, and the changes and pull request. Draw it under a `UiProvider`, and inside the task's diff scope
 * (`TaskDiffProvider` and `TaskDiffVisibilityStoreProvider`) when it has one, so the Changes row can count lines:
 *   WiredTaskNavigation(h, { props: { taskId, sessionId } })
 * A session's menu and dialog are drawn beside its row, as React drew them, so the rows hold no state of their own.
 */
export const WiredTaskNavigation = Html.component({
	name: 'WiredTaskNavigation',
	props: Schema.Struct({ taskId: Schema.String, sessionId: Schema.optional(Schema.String) }),
	model: Schema.Struct({
		task: opaque<TaskRead>(),
		sessions: opaque<SessionsRead>(),
		artifacts: opaque<TaskArtifact[]>(),
		search: opaque<TaskNavigationSearch>(),
		pathname: Schema.String,
		searchTask: Schema.NullOr(Schema.String),
		unread: opaque<ReadonlySet<string>>(),
		showArchived: Schema.Boolean,
		menu: Schema.NullOr(Schema.String),
		dialog: Schema.NullOr(Schema.Struct({ sessionId: Schema.String, dialog: SessionDialogName })),
		artifactMenu: Schema.NullOr(Schema.String),
	}),
	message: NavigationMessage,
	restore: false,
	reads: {
		ui: UiProvider,
		taskDiff: { owner: TaskDiffProvider, optional: true },
		visibility: { owner: TaskDiffVisibilityStoreProvider, optional: true },
	},
}).make({
	init: () => {
		const { location } = readRouter().state
		const searchTask: unknown = (location.search as Readonly<Record<string, unknown>>).task
		return {
			task: noLiveQueryRead(),
			sessions: noLiveQueryRead(),
			artifacts: [],
			// SAFETY: the router parses search params into an object, as `useSearch` assumed.
			search: location.search as TaskNavigationSearch,
			pathname: location.pathname,
			searchTask: typeof searchTask === 'string' ? searchTask : null,
			unread: useUnreadStore.getState().unreadSessionIds,
			showArchived: false,
			menu: null,
			dialog: null,
			artifactMenu: null,
		}
	},
	update: {
		ChangedTask: ($, { read }) => $.evolve({ task: read }),
		ChangedSessions: ($, { read }) => $.evolve({ sessions: read }),
		ChangedArtifacts: ($, { artifacts }) => $.evolve({ artifacts }),
		ChangedSearch: ($, { search }) => $.evolve({ search }),
		ChangedPathname: ($, { pathname }) => $.evolve({ pathname }),
		ChangedSearchTask: ($, { searchTask }) => $.evolve({ searchTask }),
		ChangedUnread: ($, { unread }) => $.evolve({ unread }),
		ClickedCloseNavigation: ($) => $.send(UiProvider, UiStateMessage.ToggledTaskSidebar()),
		ClickedNewSessionLink: ($) =>
			$.run(GoToNewSession.make({ taskId: $.props.taskId })).send(
				UiProvider,
				UiStateMessage.RequestedTaskSidebarCloseOnNarrow(),
			),
		ClickedArchivedSessions: ($) => $.evolve({ showArchived: (shown) => !shown }),
		ClickedSessionRow: ($, { sessionId }) => {
			const session = ($.model.sessions.data ?? []).find((entry) => entry.id === sessionId)
			return $.run(SelectTaskSession.make({ taskId: session?.task_id ?? null, sessionId })).send(
				UiProvider,
				UiStateMessage.RequestedTaskSidebarCloseOnNarrow(),
			)
		},
		RightClickedSessionRow: ($, { sessionId }) => $.evolve({ menu: sessionId }),
		RequestedCloseSessionMenu: ($) => $.evolve({ menu: null }),
		RequestedSessionDialog: ($, { sessionId, dialog }) => $.evolve({ dialog: { sessionId, dialog } }),
		RequestedCloseSessionDialog: ($) => $.evolve({ dialog: null }),
		RequestedToastSessionDialog: ($, { text }) => $.send(UiProvider, UiStateMessage.ShowedToast({ text })),
		ClickedArtifactRow: ($, { artifactId }) =>
			$.run(
				OpenTaskTab.make({
					taskId: $.props.taskId,
					sessionId: $.props.sessionId ?? null,
					search: $.model.search,
					tab: `artifact:${artifactId}`,
				}),
			).send(UiProvider, UiStateMessage.RequestedTaskSidebarCloseOnNarrow()),
		RightClickedArtifactRow: ($, { artifactId }) => $.evolve({ artifactMenu: artifactId }),
		RequestedCloseArtifactMenu: ($) => $.evolve({ artifactMenu: null }),
		ClickedChanges: ($) =>
			$.run(
				OpenTaskTab.make({
					taskId: $.props.taskId,
					sessionId: $.props.sessionId ?? null,
					search: $.model.search,
					tab: 'review',
				}),
			).send(UiProvider, UiStateMessage.RequestedTaskSidebarCloseOnNarrow()),
		RequestedToastTaskDetails: ($, { text }) => $.send(UiProvider, UiStateMessage.ShowedToast({ text })),
	},
	subscriptions: ({ props }) => [
		Subscription.make('task', [props.taskId], ([taskId]) =>
			taskRowStream(taskId).pipe(Stream.map((read) => NavigationMessage.ChangedTask({ read }))),
		),
		Subscription.make('sessions', [props.taskId], ([taskId]) =>
			taskSessionsStream(taskId).pipe(Stream.map((read) => NavigationMessage.ChangedSessions({ read }))),
		),
		Subscription.make('artifacts', [props.taskId], ([taskId]) =>
			artifactsOfTaskStream(taskId).pipe(
				Stream.map((artifacts) => NavigationMessage.ChangedArtifacts({ artifacts })),
			),
		),
		Subscription.make(
			'search',
			taskNavigationSearchStream().pipe(Stream.map((search) => NavigationMessage.ChangedSearch({ search }))),
		),
		Subscription.make(
			'pathname',
			pathnameStream().pipe(Stream.map((pathname) => NavigationMessage.ChangedPathname({ pathname }))),
		),
		Subscription.make(
			'search-task',
			searchParamStream('task').pipe(
				Stream.map((searchTask) =>
					NavigationMessage.ChangedSearchTask({
						searchTask: typeof searchTask === 'string' ? searchTask : null,
					}),
				),
			),
		),
		Subscription.make(
			'unread',
			zustandStream(useUnreadStore, (state) => state.unreadSessionIds).pipe(
				Stream.map((unread) => NavigationMessage.ChangedUnread({ unread })),
			),
		),
	],
	view: (h, model) => {
		const { taskId, sessionId } = h.props
		const { search, unread, showArchived, menu, dialog, artifactMenu } = model
		const { task, sessions } = taskOf(model.task, model.sessions)
		if (!task) {
			return h.text('')
		}
		// Newest first: the session you are most likely to want sits under the title.
		const newestFirst = [...sessions].reverse()
		const active = newestFirst.filter((session) => !session.archived && session.status !== 'draft')
		const archived = newestFirst.filter((session) => session.archived && session.status !== 'draft')
		const documents = model.artifacts.filter(isListedArtifact)
		const ordered = [
			...documents.filter((artifact) => !isPromptArtifact(artifact)),
			...documents.filter(isPromptArtifact),
		]
		const resource = h.reads.taskDiff
		const visibilityStore = h.reads.visibility
		const rowsOf = (session: Session) =>
			sessionRows(h, {
				session,
				selectedSessionId: sessionId,
				search,
				unread: unread.has(session.id),
				menu: menu === session.id,
				dialog: dialog?.sessionId === session.id ? dialog.dialog : null,
			})
		const archivedRows = showArchived ? archived.flatMap(rowsOf) : []
		// `to="/" search={{ task }}` is the link TanStack marks active on the new-task page of this task.
		const newSessionActive = model.pathname === '/' && model.searchTask === taskId
		return h.aside
			.class(`task-nav${h.reads.ui.taskSidebarOpen ? ' open' : ''}`)
			.attr('aria-label', 'Task navigation')
			.children(
				h.header.class('task-nav-head').children(
					WiredTaskTitle(h, { props: { taskId } }),
					h.button
						.attrs({ type: 'button', 'aria-label': 'Close task navigation' })
						.class('iconbtn task-nav-close')
						.on('click', NavigationMessage.ClickedCloseNavigation())
						.children(Icon(h, 'PanelLeftClose', PanelLeftClose, { class: 'i' })),
				),
				WiredTaskTools(h, { props: { taskId } }),
				WiredTaskDetails(h, {
					props: { taskId },
					onEmit: { RequestedToast: ({ text }) => NavigationMessage.RequestedToastTaskDetails({ text }) },
				}),
				h.nav
					.class('task-nav-groups')
					.attr('aria-label', 'Sessions and artifacts')
					.children(
						h.section
							.class('task-nav-group task-nav-sessions')
							.attr('aria-label', 'Sessions')
							.children(
								h.div.class('section').children(
									'Sessions',
									h.span.class('sp'),
									task.is_draft
										? null
										: h.a
												.attrs({
													href: hrefOf({ to: '/', search: { task: taskId } }),
													'aria-label': 'New session',
													title: 'New session',
												})
												.attr('data-status', newSessionActive ? 'active' : undefined)
												.attr('aria-current', newSessionActive ? 'page' : undefined)
												.class('section-act')
												.on(
													'click',
													(click) =>
														isPlainLeftClick(click)
															? NavigationMessage.ClickedNewSessionLink()
															: undefined,
													{ preventDefault: true },
												)
												.children(Icon(h, 'Plus', Plus, { class: 'i sm' })),
								),
								h.div.class('task-nav-entries').children(
									...active.flatMap(rowsOf),
									active.length === 0 ? h.div.class('empty').children('No sessions yet') : null,
									archived.length > 0
										? h.button
												.attrs({
													type: 'button',
													'aria-expanded': String(showArchived),
													'aria-label': `Archived sessions, ${archived.length}`,
												})
												.class('row task-history')
												.on('click', NavigationMessage.ClickedArchivedSessions())
												.children(
													h.span.class('t').children('Archived sessions'),
													h.span.class('meta').children(String(archived.length)),
												)
										: null,
									...archivedRows,
								),
								ResizeHandle(h, {
									key: 'task-sessions',
									props: { pane: 'task-sessions', edge: 'bottom' },
								}),
							),
						h.section
							.class('task-nav-group')
							.attr('aria-label', 'Artifacts')
							.children(
								h.div.class('section').children('Artifacts'),
								h.div.class('task-nav-entries').children(
									...ordered.flatMap((artifact) =>
										artifactRows(h, {
											artifact,
											selected: search.artifactId === artifact.id,
											menu: artifactMenu === artifact.id,
										}),
									),
									ordered.length === 0 ? h.div.class('empty').children('No artifacts yet') : null,
								),
							),
						canReview(task)
							? h.section
									.class('task-nav-group task-nav-views')
									.attr('aria-label', 'Task views')
									.children(
										h.button
											.attrs({ type: 'button' })
											.attr('aria-current', search.view === 'changes' ? 'page' : undefined)
											.class(
												`row${search.view === 'changes' || search.diffFileId || search.diffCommentId ? ' sel' : ''}`,
											)
											.on('click', NavigationMessage.ClickedChanges())
											.children(
												Icon(h, 'FileDiff', FileDiff, { class: 'i', strokeWidth: 1.6 }),
												h.span.class('t').children('Changes'),
												// Outside a task diff scope (a task that never settled) there is nothing to count.
												resource && visibilityStore
													? DiffTotals(h, { props: { task, resource, visibilityStore } })
													: null,
											),
										WiredPullRequestRow(h, { props: { taskId, sessionId, search } }),
									)
							: null,
					),
				ResizeHandle(h, { key: 'task-nav', props: { pane: 'task-nav', edge: 'right' } }),
			)
	},
})
