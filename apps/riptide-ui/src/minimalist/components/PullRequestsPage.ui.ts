import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { PullRequestBranch } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/list-branches'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { QueriesObserver, type QueryObserverResult } from '@tanstack/query-core'
import { Effect, Schema, Stream } from 'effect'
import { ArrowUpRight, GitMerge, GitPullRequest, Search } from 'lucide'

import { ApiBridge } from '@/effect-ui/bridge-keys'
import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { readQueryClient } from '@/effect-ui/query.ui'
import { hrefOf, navigate } from '@/effect-ui/router.ui'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { buildTaskTree, settingUpTaskIds, type TaskRow } from '@/minimalist/lib/data'
import {
	allSessionsStream,
	archivedProjectsStream,
	projectsStream,
	taskTreeTasksStream,
	type WorkspaceProjects,
	workspaceProjectsStream,
	workspaceTaskIdsKey,
} from '@/minimalist/lib/data.ui'
import { formatAge, plural } from '@/minimalist/lib/format'
import { pullRequestBranchesQuery } from '@/minimalist/lib/pull-requests'
import { retryTaskPullRequest } from '@/minimalist/lib/pull-requests.ui'
import { failedSetupsKey, failedSetupsStream } from '@/minimalist/lib/workspace-setup.ui'

import { PullRequestDetail } from './PullRequestPanel.ui'
import { Segmented } from './SettingsControls.ui'

/** How many recent tasks the inbox asks about. Each is one cheap database read. */
const RECENT_TASKS = 40

type PullRequest = NonNullable<PullRequestBranch['pullRequest']>

type Entry = { row: TaskRow; branch: PullRequestBranch; pullRequest: PullRequest }

type Scope = 'open' | 'all'

const STATE_ORDER = { open: 0, merged: 1, closed: 2 } as const

const SCOPES: Array<{ value: Scope; label: string }> = [
	{ value: 'open', label: 'Open' },
	{ value: 'all', label: 'All' },
]

type TasksRead = Stream.Success<ReturnType<typeof taskTreeTasksStream>>
type SessionsRead = Stream.Success<ReturnType<typeof allSessionsStream>>
type ProjectRows = Stream.Success<ReturnType<typeof projectsStream>>['data']
type ArchivedProjectRows = NonNullable<Stream.Success<ReturnType<typeof archivedProjectsStream>>['data']>['projects']
type BranchesOutput = RiptideApiOutputs['integrations']['github']['pullRequests']['listPullRequestBranches']

// What the page reads of one task's `useQueries` entry.
type BranchesRead = {
	readonly branches: BranchesOutput['branches'] | undefined
	readonly hasData: boolean
	readonly isLoading: boolean
	readonly isError: boolean
	readonly isFetching: boolean
}

// The reads of the tasks named by `key` (their ids, joined), in the order of the key; null before the first read.
type PullRequestReads = { readonly key: string | null; readonly reads: ReadonlyArray<BranchesRead> }

const NO_FAILED_SETUPS: ReadonlySet<string> = new Set()

const NO_WORKSPACE_PROJECTS: WorkspaceProjects = { projectByTask: new Map(), failedWorkspaceTasks: new Set() }

// A live read that has not delivered yet: the hook's first render, before its rows arrive.
const pending = <A extends { readonly isReady: boolean }>(read: A): A => ({ ...read, isReady: false })

// `useQueries` over each task's pull request branches: the task's branches and their PRs share one cache entry per task.
const pullRequestReadsStream = (taskIdsKey: string): Stream.Stream<PullRequestReads> =>
	bridgeStream(ApiBridge).pipe(
		Stream.switchMap((api) =>
			Stream.suspend(() => {
				const taskIds = taskIdsKey === '' ? [] : taskIdsKey.split(',')
				const observer = new QueriesObserver(
					readQueryClient(),
					taskIds.map((taskId) => pullRequestBranchesQuery(api.queryClient, taskId)),
				)
				return storeStream({
					subscribe: (changed) => observer.subscribe(() => changed()),
					// SAFETY: each observer was built from `listPullRequestBranches.queryOptions`, so its data is `BranchesOutput`.
					read: () => observer.getCurrentResult() as ReadonlyArray<QueryObserverResult<BranchesOutput>>,
				}).pipe(
					Stream.map(
						(results): PullRequestReads => ({
							key: taskIdsKey,
							reads: taskIds.map((_, index) => ({
								branches: results[index]?.data?.branches,
								hasData: Boolean(results[index]?.data),
								isLoading: results[index]?.isLoading === true,
								isError: results[index]?.isError === true,
								isFetching: results[index]?.isFetching === true,
							})),
						}),
					),
				)
			}),
		),
	)

const userIdStream = () =>
	browserAuthStream().pipe(
		Stream.map((auth) => auth.user?.id),
		Stream.changes,
	)

const taskLinkOptions = (taskId: string) => ({ to: '/tasks/$taskId', params: { taskId } }) as const

const isPlainLeftClick = (click: {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}) => click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

const GoToTask = Command.make('app/minimalist/GoToPullRequestTask', { args: { taskId: Schema.String } }, ({ taskId }) =>
	navigate(taskLinkOptions(taskId)).pipe(Effect.as(Component.noop)),
)

// Asks GitHub again about the tasks whose branches could not be read.
const RetryPullRequests = Command.make(
	'app/minimalist/RetryPullRequests',
	{ args: { taskIds: Schema.Array(Schema.String) } },
	({ taskIds }) =>
		Effect.forEach(taskIds, (taskId) => retryTaskPullRequest(taskId), {
			concurrency: 'unbounded',
			discard: true,
		}).pipe(Effect.as(Component.noop)),
)

function describe(pullRequest: PullRequest): string {
	if (pullRequest.state === 'merged') {
		return 'merged'
	}
	if (pullRequest.state === 'closed') {
		return 'closed'
	}
	if (pullRequest.isDraft) {
		return 'draft'
	}
	if (pullRequest.reviewDecision === 'APPROVED') {
		return 'approved'
	}
	if (pullRequest.reviewDecision === 'CHANGES_REQUESTED') {
		return 'changes requested'
	}
	if (pullRequest.merge?.mergeStateStatus === 'DIRTY') {
		return 'has conflicts'
	}
	return 'ready for review'
}

const toneOf = (pullRequest: PullRequest): 'merged' | 'muted' | 'open' => {
	if (pullRequest.state === 'merged') {
		return 'merged'
	}
	return pullRequest.state === 'closed' || pullRequest.isDraft ? 'muted' : 'open'
}

const PullRequestIcon = <Msg>(h: Html.H<Msg>, pullRequest: PullRequest) =>
	pullRequest.state === 'merged'
		? Icon(h, 'GitMerge', GitMerge, { class: `i sm pr-ico ${toneOf(pullRequest)}` })
		: Icon(h, 'GitPullRequest', GitPullRequest, { class: `i sm pr-ico ${toneOf(pullRequest)}` })

const emptyTitle = (input: { readonly needle: string; readonly scope: Scope; readonly entries: number }): string => {
	if (input.needle) {
		return 'No matches'
	}
	return input.scope === 'open' && input.entries > 0 ? 'No open pull requests' : 'No pull requests yet'
}

export const PullRequestsPageEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

export const PullRequestsPageMessage = UiSchema.TaggedEnum({
	ChangedTasks: { read: opaque<TasksRead>() },
	ChangedSessions: { read: opaque<SessionsRead>() },
	ChangedProjects: { projects: opaque<ProjectRows>(), pending: Schema.Boolean },
	ChangedArchivedProjects: { projects: opaque<ArchivedProjectRows | undefined>() },
	ChangedWorkspaceProjects: { projects: opaque<WorkspaceProjects>() },
	ChangedFailedSetups: { failed: opaque<ReadonlySet<string>>() },
	ChangedUserId: { userId: Schema.UndefinedOr(Schema.String) },
	ChangedPullRequestReads: { reads: opaque<PullRequestReads>() },
	UpdatedFilter: { filter: Schema.String },
	PickedScope: { scope: Schema.Literals(['open', 'all']) },
	ClickedPullRequest: { id: Schema.String },
	ClickedShowAll: {},
	ClickedRetry: {},
	ClickedOpenTask: { taskId: Schema.String },
	RequestedToastPullRequestDetail: { text: Schema.String },
})

const PullRequestsPageModel = Schema.Struct({
	tasks: opaque<TasksRead>(),
	sessions: opaque<SessionsRead>(),
	projects: opaque<ProjectRows>(),
	projectsPending: Schema.Boolean,
	archivedProjects: opaque<ArchivedProjectRows | undefined>(),
	workspaceProjects: opaque<WorkspaceProjects>(),
	failedSetups: opaque<ReadonlySet<string>>(),
	userId: Schema.UndefinedOr(Schema.String),
	pullRequests: opaque<PullRequestReads>(),
	filter: Schema.String,
	scope: Schema.Literals(['open', 'all']),
	selectedId: Schema.NullOr(Schema.String),
})

type PageModel = typeof PullRequestsPageModel.Type

// `useTaskTree()`, from the reads the Model holds.
const treeOf = (model: PageModel) =>
	buildTaskTree({
		tasks: model.tasks.data ?? [],
		sessions: model.sessions.data ?? [],
		projects: model.projects,
		archivedProjects: model.archivedProjects,
		projectByTask: model.workspaceProjects.projectByTask,
		failedWorkspaceTasks: model.workspaceProjects.failedWorkspaceTasks,
		setupFailed: model.failedSetups,
		userId: model.userId,
		archived: false,
		scope: 'mine',
		isReady: model.tasks.isReady && model.sessions.isReady && !model.projectsPending,
	})

const recentRowsOf = (model: PageModel) => treeOf(model).recent.slice(0, RECENT_TASKS)

const taskIdsKeyOf = (rows: ReadonlyArray<TaskRow>) => rows.map((row) => row.task.id).join(',')

const PENDING_READ: BranchesRead = {
	branches: undefined,
	hasData: false,
	isLoading: true,
	isError: false,
	isFetching: true,
}

// The read of each row, in order: reads for another set of tasks are not these rows' yet.
const readsOf = (model: PageModel, rows: ReadonlyArray<TaskRow>): ReadonlyArray<BranchesRead> => {
	const { key, reads } = model.pullRequests
	return key === taskIdsKeyOf(rows) ? reads : rows.map(() => PENDING_READ)
}

/**
 * Every pull request your recent tasks opened, newest work first, with the task's PR detail beside it. PRs HumanLayer
 * never saw are not listed. A toast the detail asks for comes back as `RequestedToast`.
 *   PullRequestsPage(h, { props: {}, onEmit: { RequestedToast: ({ text }) => ... } })
 */
export const PullRequestsPage = Html.component({
	name: 'PullRequestsPage',
	props: Schema.Struct({}),
	model: PullRequestsPageModel,
	message: PullRequestsPageMessage,
	events: PullRequestsPageEvents,
	restore: false,
}).make({
	init: () => ({
		tasks: pending(noLiveQueryRead()),
		sessions: pending(noLiveQueryRead()),
		projects: undefined,
		projectsPending: true,
		archivedProjects: undefined,
		workspaceProjects: NO_WORKSPACE_PROJECTS,
		failedSetups: NO_FAILED_SETUPS,
		userId: undefined,
		pullRequests: { key: null, reads: [] },
		filter: '',
		scope: 'open',
		selectedId: null,
	}),
	update: {
		ChangedTasks: ($, { read }) => $.evolve({ tasks: read }),
		ChangedSessions: ($, { read }) => $.evolve({ sessions: read }),
		ChangedProjects: ($, { projects, pending: projectsPending }) => $.evolve({ projects, projectsPending }),
		ChangedArchivedProjects: ($, { projects }) => $.evolve({ archivedProjects: projects }),
		ChangedWorkspaceProjects: ($, { projects }) => $.evolve({ workspaceProjects: projects }),
		ChangedFailedSetups: ($, { failed }) => $.evolve({ failedSetups: failed }),
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedPullRequestReads: ($, { reads }) => $.evolve({ pullRequests: reads }),
		UpdatedFilter: ($, { filter }) => $.evolve({ filter }),
		PickedScope: ($, { scope }) => $.evolve({ scope }),
		ClickedPullRequest: ($, { id }) => $.evolve({ selectedId: id }),
		ClickedShowAll: ($) => $.evolve({ scope: 'all' }),
		ClickedRetry: ($) => {
			const rows = recentRowsOf($.model)
			const reads = readsOf($.model, rows)
			const taskIds = rows
				.filter((_, index) => reads[index]?.isError && !reads[index]?.hasData)
				.map((row) => row.task.id)
			return $.run(RetryPullRequests.make({ taskIds }))
		},
		ClickedOpenTask: ($, { taskId }) => $.run(GoToTask.make({ taskId })),
		RequestedToastPullRequestDetail: ($, { text }) => $.emit(PullRequestsPageEvents.RequestedToast({ text })),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'tasks',
			taskTreeTasksStream(false).pipe(Stream.map((read) => PullRequestsPageMessage.ChangedTasks({ read }))),
		),
		Subscription.make(
			'sessions',
			allSessionsStream().pipe(Stream.map((read) => PullRequestsPageMessage.ChangedSessions({ read }))),
		),
		Subscription.make(
			'projects',
			projectsStream().pipe(
				Stream.map((query) =>
					PullRequestsPageMessage.ChangedProjects({ projects: query.data, pending: query.isPending }),
				),
			),
		),
		Subscription.make(
			'archived-projects',
			archivedProjectsStream().pipe(
				Stream.map((query) =>
					PullRequestsPageMessage.ChangedArchivedProjects({ projects: query.data?.projects }),
				),
			),
		),
		Subscription.make('workspace-projects', [workspaceTaskIdsKey(model.tasks.data ?? [])], ([key]) =>
			workspaceProjectsStream(key).pipe(
				Stream.map((projects) => PullRequestsPageMessage.ChangedWorkspaceProjects({ projects })),
			),
		),
		Subscription.make('failed-setups', [failedSetupsKey(settingUpTaskIds(model.sessions.data ?? []))], ([key]) =>
			failedSetupsStream(key).pipe(
				Stream.map((failed) => PullRequestsPageMessage.ChangedFailedSetups({ failed })),
			),
		),
		Subscription.make(
			'user',
			userIdStream().pipe(Stream.map((userId) => PullRequestsPageMessage.ChangedUserId({ userId }))),
		),
		Subscription.make('pull-requests', [taskIdsKeyOf(recentRowsOf(model))], ([key]) =>
			pullRequestReadsStream(key).pipe(
				Stream.map((reads) => PullRequestsPageMessage.ChangedPullRequestReads({ reads })),
			),
		),
	],
	view: (h, model) => {
		const tree = treeOf(model)
		const rows = tree.recent.slice(0, RECENT_TASKS)
		const reads = readsOf(model, rows)
		const { filter, scope, selectedId } = model

		const loading = !tree.isReady || reads.some((read) => read.isLoading)
		// Tasks GitHub couldn't be asked about; their PRs are missing from the list, not absent.
		const failed = reads.filter((read) => read.isError && !read.hasData)
		const allFailed = failed.length > 0 && failed.length === rows.length
		const retrying = failed.some((read) => read.isFetching)

		const entries: Entry[] = rows.flatMap((row, index) =>
			(reads[index]?.branches ?? []).flatMap((branch) =>
				branch.pullRequest ? [{ row, branch, pullRequest: branch.pullRequest }] : [],
			),
		)
		const needle = filter.trim().toLowerCase()
		const visible = entries
			.filter((entry) => scope === 'all' || entry.pullRequest.state === 'open')
			.filter(
				(entry) =>
					!needle ||
					`${entry.pullRequest.title} ${entry.branch.repoFullName} ${entry.branch.branch} ${entry.row.task.name}`
						.toLowerCase()
						.includes(needle),
			)
			.sort(
				(a, b) =>
					STATE_ORDER[a.pullRequest.state] - STATE_ORDER[b.pullRequest.state] ||
					b.row.lastActivity - a.row.lastActivity,
			)
		const selected = visible.find((entry) => entry.pullRequest.id === selectedId) ?? visible[0] ?? null

		return h.main.class('main prs').children(
			h.div.class('titlebar').children(
				h.span.class('title').children('Pull requests'),
				h.span.class('sp'),
				entries.length > 0
					? Segmented(h, {
							label: 'Show',
							value: scope,
							options: SCOPES,
							onChange: (value) => PullRequestsPageMessage.PickedScope({ scope: value }),
						})
					: null,
			),
			h.div.class('inbox-body').children(
				h.div.class('inbox-list').children(
					entries.length > 0
						? h.label
								.key('search')
								.class('inbox-search')
								.children(
									Icon(h, 'Search', Search, { class: 'i sm', strokeWidth: 1.6 }),
									h.input
										.attrs({
											placeholder: 'Search pull requests',
											'aria-label': 'Search pull requests',
										})
										.value(filter)
										.on('input', ({ value }) =>
											PullRequestsPageMessage.UpdatedFilter({ filter: value }),
										),
								)
						: null,
					visible.length > 0 ? h.div.key('section').class('section').children('From your tasks') : null,
					...visible.map((entry) =>
						h.button
							.key(entry.pullRequest.id)
							.attrs({
								type: 'button',
								'aria-current': entry === selected ? 'true' : undefined,
							})
							.class(`inbox-row${entry === selected ? ' sel' : ''}`)
							.on('click', PullRequestsPageMessage.ClickedPullRequest({ id: entry.pullRequest.id }))
							.children(
								PullRequestIcon(h, entry.pullRequest),
								h.span
									.class('t')
									.children(
										h.b.children(entry.pullRequest.title),
										h.span
											.class('muted')
											.children(
												`${entry.branch.repoFullName} · ${entry.branch.branch} · ${describe(entry.pullRequest)}`,
											),
									),
								h.span.class('muted age').children(formatAge(entry.row.lastActivity)),
							),
					),
					loading && visible.length === 0 ? h.div.key('loading').class('boot-mark') : null,
					!loading && allFailed
						? h.div
								.key('all-failed')
								.class('inbox-empty')
								.attrs({ role: 'alert' })
								.children(
									Icon(h, 'GitPullRequest', GitPullRequest, { class: 'i', strokeWidth: 1.4 }),
									h.b.children('Could not load pull requests'),
									h.span
										.class('muted')
										.children(
											"GitHub didn't answer. PRs from your tasks show up here once it does.",
										),
									h.button
										.attrs({ type: 'button' })
										.class('btn')
										.disabled(retrying)
										.on('click', PullRequestsPageMessage.ClickedRetry())
										.children(retrying ? 'Trying again…' : 'Try again'),
								)
						: null,
					!loading && failed.length > 0 && !allFailed
						? h.div
								.key('some-failed')
								.class('inbox-failed')
								.attrs({ role: 'alert' })
								.children(
									`Could not check ${plural(failed.length, 'task', 'tasks')} with GitHub, so ${failed.length === 1 ? 'its PRs are' : 'their PRs are'} missing.`,
									h.button
										.attrs({ type: 'button' })
										.class('linkbtn')
										.disabled(retrying)
										.on('click', PullRequestsPageMessage.ClickedRetry())
										.children(retrying ? 'Trying again…' : 'Try again'),
								)
						: null,
					!loading && visible.length === 0 && !allFailed
						? h.div
								.key('empty')
								.class('inbox-empty')
								.children(
									Icon(h, 'GitPullRequest', GitPullRequest, { class: 'i', strokeWidth: 1.4 }),
									h.b.children(emptyTitle({ needle, scope, entries: entries.length })),
									!needle && scope === 'open' && entries.length > 0
										? h.button
												.attrs({ type: 'button' })
												.class('btn')
												.on('click', PullRequestsPageMessage.ClickedShowAll())
												.children(
													`Show ${plural(entries.length, 'merged or closed PR', 'merged or closed PRs')}`,
												)
										: h.span
												.class('muted')
												.children('PRs the agent opens from your tasks show up here.'),
								)
						: null,
				),
				selected
					? h.div
							.key(selected.pullRequest.id)
							.class('inbox-detail')
							.children(
								h.div.class('inbox-acts').children(
									h.a
										.attr('href', hrefOf(taskLinkOptions(selected.row.task.id)))
										.class('btn')
										.on(
											'click',
											(click) =>
												isPlainLeftClick(click)
													? PullRequestsPageMessage.ClickedOpenTask({
															taskId: selected.row.task.id,
														})
													: undefined,
											{ preventDefault: true },
										)
										.children('Open task'),
									h.a
										.attrs({ href: selected.pullRequest.url, target: '_blank', rel: 'noreferrer' })
										.class('btn')
										.children('GitHub ', Icon(h, 'ArrowUpRight', ArrowUpRight, { class: 'i sm' })),
								),
								PullRequestDetail(h, {
									key: selected.pullRequest.id,
									props: {
										taskId: selected.row.task.id,
										sessionId: selected.row.latest?.id ?? null,
										branch: selected.branch,
										pullRequest: selected.pullRequest,
									},
									onEmit: {
										RequestedToast: ({ text }) =>
											PullRequestsPageMessage.RequestedToastPullRequestDetail({ text }),
									},
								}),
							)
					: null,
			),
		)
	},
})
