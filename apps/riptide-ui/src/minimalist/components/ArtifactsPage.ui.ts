import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { and, eq } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'
import { FileText, Image, MessageSquare, Search } from 'lucide'

import { noLiveQueryRead, syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { hrefOf, navigate } from '@/effect-ui/router.ui'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { artifactName, isImageArtifact, isListedArtifact, isPromptArtifact } from '@/minimalist/lib/artifacts'
import { buildTaskTree, type RecentArtifact, settingUpTaskIds, type TaskRow } from '@/minimalist/lib/data'
import {
	allSessionsStream,
	archivedProjectsStream,
	projectsStream,
	recentArtifactsOf,
	recentArtifactsStream,
	taskTreeTasksStream,
	type WorkspaceProjects,
	workspaceProjectsStream,
	workspaceTaskIdsKey,
} from '@/minimalist/lib/data.ui'
import { formatAge, plural, toMs } from '@/minimalist/lib/format'
import { failedSetupsKey, failedSetupsStream } from '@/minimalist/lib/workspace-setup.ui'

import { ArtifactView } from './ArtifactPanel.ui'

type Entry = { artifact: RecentArtifact; row: TaskRow; project: string }

type TasksRead = Stream.Success<ReturnType<typeof taskTreeTasksStream>>
type SessionsRead = Stream.Success<ReturnType<typeof allSessionsStream>>
type ProjectRows = Stream.Success<ReturnType<typeof projectsStream>>['data']
type ArchivedProjectRows = NonNullable<Stream.Success<ReturnType<typeof archivedProjectsStream>>['data']>['projects']
type ArtifactsRead = Stream.Success<ReturnType<typeof recentArtifactsStream>>

// `useOpenThreadCounts`: unresolved first comments, since replies belong to them.
const openThreadsStream = () =>
	syncLiveQueryStream((q, { artifactCommentsCollection: comments }) =>
		q
			.from({ comments })
			.where(({ comments }) => and(eq(comments.is_resolved, false), eq(comments.is_deleted, false)))
			.select(({ comments }) => ({
				artifactId: comments.artifact_id,
				replyTo: comments.reply_to_comment_id,
			})),
	)

type ThreadsRead = Stream.Success<ReturnType<typeof openThreadsStream>>

const NO_FAILED_SETUPS: ReadonlySet<string> = new Set()

const NO_WORKSPACE_PROJECTS: WorkspaceProjects = { projectByTask: new Map(), failedWorkspaceTasks: new Set() }

// A live read that has not delivered yet: the hook's first render, before its rows arrive.
const pending = <A extends { readonly isReady: boolean }>(read: A): A => ({ ...read, isReady: false })

const userIdStream = () =>
	browserAuthStream().pipe(
		Stream.map((auth) => auth.user?.id),
		Stream.changes,
	)

const taskLinkOptions = (taskId: string, artifactId: string) =>
	({ to: '/tasks/$taskId', params: { taskId }, search: { artifactId } }) as const

const isPlainLeftClick = (click: {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}) => click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

export const GoToArtifact = Command.make(
	'app/minimalist/GoToArtifactTask',
	{ args: { taskId: Schema.String, artifactId: Schema.String } },
	({ taskId, artifactId }) => navigate(taskLinkOptions(taskId, artifactId)).pipe(Effect.as(Component.noop)),
)

export const ArtifactsPageMessage = UiSchema.TaggedEnum({
	ChangedTasks: { read: opaque<TasksRead>() },
	ChangedSessions: { read: opaque<SessionsRead>() },
	ChangedProjects: { projects: opaque<ProjectRows>(), pending: Schema.Boolean },
	ChangedArchivedProjects: { projects: opaque<ArchivedProjectRows | undefined>() },
	ChangedWorkspaceProjects: { projects: opaque<WorkspaceProjects>() },
	ChangedFailedSetups: { failed: opaque<ReadonlySet<string>>() },
	ChangedUserId: { userId: Schema.UndefinedOr(Schema.String) },
	ChangedArtifacts: { read: opaque<ArtifactsRead>() },
	ChangedThreads: { read: opaque<ThreadsRead>() },
	UpdatedFilter: { filter: Schema.String },
	ClickedArtifact: { id: Schema.String },
	ClickedOpenInTask: { taskId: Schema.String, artifactId: Schema.String },
})

const ArtifactsPageModel = Schema.Struct({
	tasks: opaque<TasksRead>(),
	sessions: opaque<SessionsRead>(),
	projects: opaque<ProjectRows>(),
	projectsPending: Schema.Boolean,
	archivedProjects: opaque<ArchivedProjectRows | undefined>(),
	workspaceProjects: opaque<WorkspaceProjects>(),
	failedSetups: opaque<ReadonlySet<string>>(),
	userId: Schema.UndefinedOr(Schema.String),
	artifacts: opaque<ArtifactsRead>(),
	threads: opaque<ThreadsRead>(),
	filter: Schema.String,
	selectedId: Schema.NullOr(Schema.String),
})

type PageModel = typeof ArtifactsPageModel.Type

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

// Open comment threads per document.
const threadCountsOf = (read: ThreadsRead): Map<string, number> => {
	const counts = new Map<string, number>()
	for (const row of read.data ?? []) {
		if (!row.replyTo) {
			counts.set(row.artifactId, (counts.get(row.artifactId) ?? 0) + 1)
		}
	}
	return counts
}

/**
 * Every document the agent wrote across your tasks, newest first, with the selected one open beside the list to read
 * and comment on. Task prompts and attachments are left out. The open document sends its toasts to the `UiProvider`
 * above, so draw the page under one.
 *   ArtifactsPage(h, { props: {} })
 */
export const ArtifactsPage = Html.component({
	name: 'ArtifactsPage',
	props: Schema.Struct({}),
	model: ArtifactsPageModel,
	message: ArtifactsPageMessage,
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
		artifacts: pending(noLiveQueryRead()),
		threads: noLiveQueryRead(),
		filter: '',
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
		ChangedArtifacts: ($, { read }) => $.evolve({ artifacts: read }),
		ChangedThreads: ($, { read }) => $.evolve({ threads: read }),
		UpdatedFilter: ($, { filter }) => $.evolve({ filter }),
		ClickedArtifact: ($, { id }) => $.evolve({ selectedId: id }),
		ClickedOpenInTask: ($, { taskId, artifactId }) => $.run(GoToArtifact.make({ taskId, artifactId })),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'tasks',
			taskTreeTasksStream(false).pipe(Stream.map((read) => ArtifactsPageMessage.ChangedTasks({ read }))),
		),
		Subscription.make(
			'sessions',
			allSessionsStream().pipe(Stream.map((read) => ArtifactsPageMessage.ChangedSessions({ read }))),
		),
		Subscription.make(
			'projects',
			projectsStream().pipe(
				Stream.map((query) =>
					ArtifactsPageMessage.ChangedProjects({ projects: query.data, pending: query.isPending }),
				),
			),
		),
		Subscription.make(
			'archived-projects',
			archivedProjectsStream().pipe(
				Stream.map((query) => ArtifactsPageMessage.ChangedArchivedProjects({ projects: query.data?.projects })),
			),
		),
		Subscription.make('workspace-projects', [workspaceTaskIdsKey(model.tasks.data ?? [])], ([key]) =>
			workspaceProjectsStream(key).pipe(
				Stream.map((projects) => ArtifactsPageMessage.ChangedWorkspaceProjects({ projects })),
			),
		),
		Subscription.make('failed-setups', [failedSetupsKey(settingUpTaskIds(model.sessions.data ?? []))], ([key]) =>
			failedSetupsStream(key).pipe(Stream.map((failed) => ArtifactsPageMessage.ChangedFailedSetups({ failed }))),
		),
		Subscription.make(
			'user',
			userIdStream().pipe(Stream.map((userId) => ArtifactsPageMessage.ChangedUserId({ userId }))),
		),
		Subscription.make(
			'artifacts',
			recentArtifactsStream().pipe(Stream.map((read) => ArtifactsPageMessage.ChangedArtifacts({ read }))),
		),
		Subscription.make(
			'threads',
			openThreadsStream().pipe(Stream.map((read) => ArtifactsPageMessage.ChangedThreads({ read }))),
		),
	],
	view: (h, model) => {
		const { recent, isReady: tasksReady } = treeOf(model)
		const { artifacts, isReady: artifactsReady } = recentArtifactsOf(model.artifacts)
		const isReady = tasksReady && artifactsReady
		const threads = threadCountsOf(model.threads)
		const { filter, selectedId } = model

		const tasks = new Map(recent.map((row) => [row.task.id, { row, project: row.projectName }] as const))
		const needle = filter.trim().toLowerCase()
		const entries: Entry[] = artifacts.flatMap((artifact) => {
			const owner = tasks.get(artifact.task_id)
			if (!owner || isPromptArtifact(artifact) || !isListedArtifact(artifact)) {
				return []
			}
			const entry = { artifact, ...owner }
			const haystack = `${artifactName(artifact.file_name)} ${owner.row.task.name} ${owner.project}`.toLowerCase()
			return !needle || haystack.includes(needle) ? [entry] : []
		})
		const selected = entries.find((entry) => entry.artifact.id === selectedId) ?? entries[0] ?? null

		return h.main.class('main').children(
			h.div.class('titlebar').children(h.span.class('title').children('Artifacts')),
			h.div.class('inbox-body docs').children(
				h.div.class('inbox-list').children(
					needle || entries.length > 0
						? h.label
								.key('search')
								.class('inbox-search')
								.children(
									Icon(h, 'Search', Search, { class: 'i sm', strokeWidth: 1.6 }),
									h.input
										.attrs({ placeholder: 'Search artifacts', 'aria-label': 'Search artifacts' })
										.value(filter)
										.on('input', ({ value }) =>
											ArtifactsPageMessage.UpdatedFilter({ filter: value }),
										),
								)
						: null,
					...entries.map((entry) => {
						const count = threads.get(entry.artifact.id)
						return h.button
							.key(entry.artifact.id)
							.attrs({ type: 'button', 'aria-current': entry === selected ? 'true' : undefined })
							.class(`inbox-row${entry === selected ? ' sel' : ''}`)
							.on('click', ArtifactsPageMessage.ClickedArtifact({ id: entry.artifact.id }))
							.children(
								isImageArtifact(entry.artifact)
									? Icon(h, 'Image', Image, { class: 'i sm pr-ico muted', strokeWidth: 1.6 })
									: Icon(h, 'FileText', FileText, { class: 'i sm pr-ico muted', strokeWidth: 1.6 }),
								h.span
									.class('t')
									.children(
										h.b.children(artifactName(entry.artifact.file_name)),
										h.span
											.class('muted')
											.children(`${entry.row.task.name ?? ''} · ${entry.project}`),
									),
								h.span.class('side').children(
									h.span
										.class('muted age')
										.children(formatAge(toMs(entry.artifact.last_updated_at ?? 0))),
									count
										? h.span
												.class('muted threads')
												.attr('title', plural(count, 'open thread'))
												.children(
													Icon(h, 'MessageSquare', MessageSquare, {
														class: 'i xs',
														strokeWidth: 1.8,
													}),
													String(count),
												)
										: null,
								),
							)
					}),
					!isReady && entries.length === 0 ? h.div.key('loading').class('boot-mark') : null,
					isReady && entries.length === 0
						? h.div
								.key('empty')
								.class('inbox-empty')
								.children(
									Icon(h, 'FileText', FileText, { class: 'i', strokeWidth: 1.4 }),
									h.b.children(needle ? 'No matches' : 'No artifacts yet'),
									h.span
										.class('muted')
										.children('Research, plans and other documents the agent writes show up here.'),
								)
						: null,
				),
				selected
					? h.div
							.key(selected.artifact.id)
							.class('inbox-detail')
							.children(
								selected.row.latest
									? ArtifactView(h, {
											task: selected.row.task,
											artifact: selected.artifact,
											sessionId: selected.row.latest.id,
											children: [
												h.a
													.attr(
														'href',
														hrefOf(
															taskLinkOptions(selected.row.task.id, selected.artifact.id),
														),
													)
													.attr('title', selected.row.task.name ?? undefined)
													.class('btn sm')
													.on(
														'click',
														(click) =>
															isPlainLeftClick(click)
																? ArtifactsPageMessage.ClickedOpenInTask({
																		taskId: selected.row.task.id,
																		artifactId: selected.artifact.id,
																	})
																: undefined,
														{ preventDefault: true },
													)
													.children('Open in task'),
											],
										})
									: null,
							)
					: null,
			),
		)
	},
})
