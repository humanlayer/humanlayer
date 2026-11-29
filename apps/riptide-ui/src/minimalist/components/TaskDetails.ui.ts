import { Command, Component, Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ResolvedTaskWorkflowType, TaskAutoAdvanceFlags } from '@humanlayer/schemas/effect/taskconfiguration'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { eq } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'
import { ChevronDown } from 'lucide'

import { noLiveQueryRead, syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { apiQueryStream, readApi } from '@/effect-ui/query.ui'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { localHostIdStream } from '@/hooks/use-colocated.ui'
import type { OrgMember } from '@/hooks/useOrgMembers'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { taskSettingsOf, taskUserSettingsStream } from '@/hooks/useTaskSettings.ui'
import { autoAdvanceFlags } from '@/minimalist/lib/auto-advance'
import { type HostView, taskBranch } from '@/minimalist/lib/data'
import {
	hostRowStream,
	hostViewOf,
	projectsStream,
	resumeCheckStream,
	taskOf,
	taskRowStream,
	taskSessionsStream,
} from '@/minimalist/lib/data.ui'
import { formatAgo, shortPath, toMs } from '@/minimalist/lib/format'
import { hostClockStream } from '@/minimalist/lib/host-clock.ui'
import { personName, taskPeople } from '@/minimalist/lib/people'
import { workflowOption, workflowOptions } from '@/minimalist/lib/task-workflow'
import { projectTaskAutoAdvanceFlags } from '@/modules/launcher-v3/launcher-v3-workflow'

import { Avatar } from './Avatar.ui'
import { Menu, MenuItem } from './Menu.ui'

type TaskRead = Stream.Success<ReturnType<typeof taskRowStream>>
type SessionsRead = Stream.Success<ReturnType<typeof taskSessionsStream>>
type UserSettingsRead = Stream.Success<ReturnType<typeof taskUserSettingsStream>>

const COPY_PATH_DONE = 'Path copied'
const COPY_PATH_FAILED = 'Could not copy the path'
const WORKFLOW_FAILED = 'Could not change the workflow. The task keeps its current one. Try again.'

const Detail = <Msg, C extends View.Children<Msg>>(
	h: Html.H<Msg>,
	input: { readonly key: string; readonly term: string; readonly children: C },
) => h.div.key(input.key).children(h.dt.children(input.term), h.dd.children(input.children))

const Person = <Msg>(
	h: Html.H<Msg>,
	input: { readonly key: string; readonly userId: string; readonly member: OrgMember | undefined },
) => {
	const name = personName(input.userId, input.member)
	return h.span
		.key(input.key)
		.class('task-person')
		.attrs({ title: input.member?.email ?? name })
		.children(
			Avatar(h, {
				key: input.key,
				props: { name, src: input.member?.profilePictureUrl, size: 18 },
			}),
			h.span.class('ell').children(name),
		)
}

// -- The task's workflow ---------------------------------------------------------------------------------------------

const WorkflowDetailProps = Schema.Struct({ taskId: Schema.String })

export const WorkflowDetailEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

const WorkflowDetailMessage = UiSchema.TaggedEnum({
	ChangedTask: { read: opaque<TaskRead>() },
	ChangedUser: { userId: Schema.NullOr(Schema.String) },
	ChangedUserSettings: { read: opaque<UserSettingsRead>() },
	ClickedWorkflow: {},
	RequestedCloseMenu: {},
	PickedWorkflow: { value: opaque<ResolvedTaskWorkflowType>() },
	FailedChangeWorkflow: {},
})

// `useTaskWorkflow(taskId).change`: the update keeps auto-advance as it was, on or off, for the new workflow.
const ChangeWorkflow = Command.make(
	'app/minimalist/ChangeWorkflow',
	{
		args: {
			taskId: Schema.String,
			workflowType: opaque<ResolvedTaskWorkflowType>(),
			flags: opaque<TaskAutoAdvanceFlags>(),
		},
	},
	({ taskId, workflowType, flags }) =>
		Effect.tryPromise(() =>
			readApi().client.tasks.update({
				taskId,
				workflowType,
				autoAdvanceQuestionsToResearch: flags.autoAdvanceQuestionsToResearch,
				autoAdvanceResearchToDesign: flags.autoAdvanceResearchToDesign,
				autoAdvancePlanToWorktree: flags.autoAdvancePlanToWorktree,
				autoAdvanceWorktreeToImplementation: flags.autoAdvanceWorktreeToImplementation,
				autoAdvanceImplementationToPr: flags.autoAdvanceImplementationToPr,
			}),
		).pipe(
			Effect.match({
				onSuccess: () => Component.noop,
				onFailure: () => WorkflowDetailMessage.FailedChangeWorkflow(),
			}),
		),
)

type WorkflowDetailModel = {
	readonly task: TaskRead
	readonly userId: string | null
	readonly userSettings: UserSettingsRead
}

// What `useTaskWorkflow` read: the task, whether its owner is the signed-in user, and the auto-advance switch.
const workflowOf = ({ task: read, userId, userSettings }: WorkflowDetailModel) => {
	const task = read.data?.[0] ?? null
	const current = task ? (task.workflow_type === 'rpi' ? 'outline_only' : task.workflow_type) : 'freeform'
	const flags = task ? autoAdvanceFlags(task) : []
	const { settings } = taskSettingsOf(task ?? undefined, userId ?? undefined, userSettings.data?.[0])
	return {
		task,
		current,
		canChange: Boolean(task && userId && task.resource_owner_user_id === userId),
		autoAdvanceOn: flags.length > 0 && flags.every((flag) => settings[flag]),
	}
}

/**
 * The task's workflow. Its owner can switch it; everyone else reads it.
 *   WorkflowDetail(h, { key?, props: { taskId }, onEmit: { RequestedToast: ... } })
 */
export const WorkflowDetail = Html.component({
	name: 'MinimalistWorkflowDetail',
	props: WorkflowDetailProps,
	model: Schema.Struct({
		open: Schema.Boolean,
		task: opaque<TaskRead>(),
		userId: Schema.NullOr(Schema.String),
		userSettings: opaque<UserSettingsRead>(),
	}),
	message: WorkflowDetailMessage,
	events: WorkflowDetailEvents,
	restore: false,
}).make({
	init: () => ({ open: false, task: noLiveQueryRead(), userId: null, userSettings: noLiveQueryRead() }),
	update: {
		ChangedTask: ($, { read }) => $.evolve({ task: read }),
		ChangedUser: ($, { userId }) => $.evolve({ userId }),
		ChangedUserSettings: ($, { read }) => $.evolve({ userSettings: read }),
		ClickedWorkflow: ($) => $.evolve({ open: true }),
		RequestedCloseMenu: ($) => $.evolve({ open: false }),
		PickedWorkflow: ($, { value }) => {
			const closed = $.evolve({ open: false })
			const { task, current, autoAdvanceOn } = workflowOf($.model)
			if (!task || value === current) {
				return closed
			}
			const flags = projectTaskAutoAdvanceFlags(
				{ workflowType: value, autoAdvance: autoAdvanceOn },
				task.worktree_timing,
			)
			return closed.run(ChangeWorkflow.make({ taskId: task.id, workflowType: value, flags }))
		},
		FailedChangeWorkflow: ($) => $.emit(WorkflowDetailEvents.RequestedToast({ text: WORKFLOW_FAILED })),
	},
	subscriptions: ({ props, model }) => [
		Subscription.make('task', [props.taskId], ([taskId]) =>
			taskRowStream(taskId).pipe(Stream.map((read) => WorkflowDetailMessage.ChangedTask({ read }))),
		),
		Subscription.make(
			'user',
			browserAuthStream().pipe(
				Stream.map((auth) => auth.user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => WorkflowDetailMessage.ChangedUser({ userId })),
			),
		),
		Subscription.make('user-settings', [props.taskId, model.userId], ([taskId, userId]) =>
			taskUserSettingsStream(taskId, userId ?? undefined).pipe(
				Stream.map((read) => WorkflowDetailMessage.ChangedUserSettings({ read })),
			),
		),
	],
	view: (h, model) => {
		const { current, canChange } = workflowOf(model)
		const option = workflowOption(current)
		if (!canChange) {
			return Detail(h, {
				key: 'workflow',
				term: 'Workflow',
				children: [h.span.attrs({ title: option.description }).children(option.label)],
			})
		}
		const anchorId = h.id('workflow')
		return Detail(h, {
			key: 'workflow',
			term: 'Workflow',
			children: [
				h.button
					.attrs({
						type: 'button',
						id: anchorId,
						'aria-label': `Workflow: ${option.label}`,
						title: `${option.description}\nChange workflow`,
					})
					.class('task-detail-pick')
					.on('click', WorkflowDetailMessage.ClickedWorkflow())
					.children(option.label, Icon(h, 'ChevronDown', ChevronDown, { class: 'i sm' })),
				Menu(h, {
					props: { anchorId, open: model.open, width: 300 },
					onEmit: { RequestedClose: () => WorkflowDetailMessage.RequestedCloseMenu() },
					slots: {
						body: workflowOptions(current).map((entry) =>
							MenuItem(h, {
								label: entry.label,
								detail: entry.description,
								checked: entry.value === current,
								onSelect: WorkflowDetailMessage.PickedWorkflow({ value: entry.value }),
							}).key(entry.value),
						),
					},
				}),
			],
		})
	},
})

// -- Where the task runs and who is on it ----------------------------------------------------------------------------

const TaskDetailsProps = Schema.Struct({ taskId: Schema.String })

export const TaskDetailsEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

const TaskDetailsMessage = UiSchema.TaggedEnum({
	ChangedTask: { read: opaque<TaskRead>() },
	ChangedSessions: { read: opaque<SessionsRead>() },
	ChangedMembers: { members: opaque<OrgMembersState>() },
	ChangedProjects: { projects: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })) },
	ChangedWorkspace: { taskId: Schema.String, projectId: Schema.optional(Schema.String) },
	ChangedArtifactAuthors: { authors: Schema.Array(Schema.NullOr(Schema.String)) },
	ChangedDiffAuthors: { authors: Schema.Array(Schema.NullOr(Schema.String)) },
	ChangedHost: { host: opaque<HostView | null>() },
	ClickedCopyDirectory: { directory: Schema.String },
	SucceededCopyPath: {},
	FailedCopyPath: {},
	RequestedToastWorkflow: { text: Schema.String },
})

const CopyPath = Command.make('app/minimalist/CopyPath', { args: { path: Schema.String } }, ({ path }) =>
	Effect.tryPromise(() => navigator.clipboard.writeText(path)).pipe(
		Effect.match({
			onSuccess: () => TaskDetailsMessage.SucceededCopyPath(),
			onFailure: () => TaskDetailsMessage.FailedCopyPath(),
		}),
	),
)

// `useHost(hostId, daemonUserId)`: the host row, rated against the clock, the local host id and the API's own check
// after a wake.
const hostViewStream = (hostId: string | null, daemonUserId: string | null): Stream.Stream<HostView | null> =>
	Stream.zipLatestAll(
		hostRowStream(hostId, daemonUserId),
		localHostIdStream(),
		hostClockStream(),
		hostClockStream().pipe(
			Stream.map((clock) => clock.resumedAt),
			Stream.changes,
			Stream.switchMap(resumeCheckStream),
		),
	).pipe(Stream.map(([read, localHostId, clock, checked]) => hostViewOf(read, clock, checked, localHostId)))

// Who left a comment on the task's documents or its diff.
const artifactAuthorsStream = (taskId: string): Stream.Stream<ReadonlyArray<string | null>> =>
	syncLiveQueryStream((q, { artifactCommentsCollection: comments }) =>
		q
			.from({ comments })
			.where(({ comments }) => eq(comments.task_id, taskId))
			.select(({ comments }) => ({ userId: comments.created_by_user_id })),
	).pipe(Stream.map((read) => (read.data ?? []).map((row) => row.userId)))

const diffAuthorsStream = (taskId: string): Stream.Stream<ReadonlyArray<string | null>> =>
	syncLiveQueryStream((q, { diffCommentsCollection: comments }) =>
		q
			.from({ comments })
			.where(({ comments }) => eq(comments.task_id, taskId))
			.select(({ comments }) => ({ userId: comments.created_by_user_id })),
	).pipe(Stream.map((read) => (read.data ?? []).map((row) => row.userId)))

/**
 * Where the task runs and who is on it: project, directory, branch, host, workflow, ticket, owner, and everyone else who
 * started a session or left a comment. A toast to show comes back as `RequestedToast`.
 *   WiredTaskDetails(h, { props: { taskId }, onEmit: { RequestedToast: ({ text }) => ... } })
 */
export const WiredTaskDetails = Html.component({
	name: 'WiredTaskDetails',
	props: TaskDetailsProps,
	model: Schema.Struct({
		task: opaque<TaskRead>(),
		sessions: opaque<SessionsRead>(),
		members: opaque<OrgMembersState>(),
		projects: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
		// The workspace read belongs to the task it was asked for; a read for another task is not this one's.
		workspace: Schema.NullOr(Schema.Struct({ taskId: Schema.String, projectId: Schema.optional(Schema.String) })),
		artifactAuthors: Schema.Array(Schema.NullOr(Schema.String)),
		diffAuthors: Schema.Array(Schema.NullOr(Schema.String)),
		host: opaque<HostView | null>(),
	}),
	message: TaskDetailsMessage,
	events: TaskDetailsEvents,
	restore: false,
}).make({
	init: () => ({
		task: noLiveQueryRead(),
		sessions: noLiveQueryRead(),
		members: { membersMap: new Map<string, OrgMember>(), isLoading: true },
		projects: [],
		workspace: null,
		artifactAuthors: [],
		diffAuthors: [],
		host: null,
	}),
	update: {
		ChangedTask: ($, { read }) => $.evolve({ task: read }),
		ChangedSessions: ($, { read }) => $.evolve({ sessions: read }),
		ChangedMembers: ($, { members }) => $.evolve({ members }),
		ChangedProjects: ($, { projects }) => $.evolve({ projects }),
		ChangedWorkspace: ($, { taskId, projectId }) => $.evolve({ workspace: { taskId, projectId } }),
		ChangedArtifactAuthors: ($, { authors }) => $.evolve({ artifactAuthors: authors }),
		ChangedDiffAuthors: ($, { authors }) => $.evolve({ diffAuthors: authors }),
		ChangedHost: ($, { host }) => $.evolve({ host }),
		ClickedCopyDirectory: ($, { directory }) => $.run(CopyPath.make({ path: directory })),
		SucceededCopyPath: ($) => $.emit(TaskDetailsEvents.RequestedToast({ text: COPY_PATH_DONE })),
		FailedCopyPath: ($) => $.emit(TaskDetailsEvents.RequestedToast({ text: COPY_PATH_FAILED })),
		RequestedToastWorkflow: ($, { text }) => $.emit(TaskDetailsEvents.RequestedToast({ text })),
	},
	subscriptions: ({ props, model }) => {
		const { task, sessions } = taskOf(model.task, model.sessions)
		const latest = latestSession(sessions)
		return [
			Subscription.make('task', [props.taskId], ([taskId]) =>
				taskRowStream(taskId).pipe(Stream.map((read) => TaskDetailsMessage.ChangedTask({ read }))),
			),
			Subscription.make('sessions', [props.taskId], ([taskId]) =>
				taskSessionsStream(taskId).pipe(Stream.map((read) => TaskDetailsMessage.ChangedSessions({ read }))),
			),
			Subscription.make(
				'members',
				orgMembersStream().pipe(Stream.map((members) => TaskDetailsMessage.ChangedMembers({ members }))),
			),
			Subscription.make(
				'projects',
				projectsStream().pipe(
					Stream.map((query) => (query.data ?? []).map(({ id, name }) => ({ id, name }))),
					Stream.map((projects) => TaskDetailsMessage.ChangedProjects({ projects })),
				),
			),
			// A workspace task belongs to its workspace's project.
			task?.workspace_id
				? Subscription.make('workspace', [task.id], ([taskId]) =>
						apiQueryStream(({ queryClient: orpc }) =>
							orpc.projectWorkspaces.getStatus.queryOptions({
								input: { taskId },
								context: { silent: true },
							}),
						).pipe(
							Stream.map((query) =>
								TaskDetailsMessage.ChangedWorkspace({
									taskId,
									projectId: query.data?.workspace.projectId,
								}),
							),
						),
					)
				: null,
			Subscription.make('artifact-authors', [props.taskId], ([taskId]) =>
				artifactAuthorsStream(taskId).pipe(
					Stream.map((authors) => TaskDetailsMessage.ChangedArtifactAuthors({ authors })),
				),
			),
			Subscription.make('diff-authors', [props.taskId], ([taskId]) =>
				diffAuthorsStream(taskId).pipe(
					Stream.map((authors) => TaskDetailsMessage.ChangedDiffAuthors({ authors })),
				),
			),
			Subscription.make('host', [latest?.host_id ?? null, latest?.created_by ?? null], ([hostId, daemonUserId]) =>
				hostViewStream(hostId, daemonUserId).pipe(
					Stream.map((host) => TaskDetailsMessage.ChangedHost({ host })),
				),
			),
		]
	},
	view: (h, model) => {
		const { task, sessions } = taskOf(model.task, model.sessions)
		if (!task) {
			return h.text('')
		}
		const latest = latestSession(sessions)
		const projectId = task.workspace_id
			? model.workspace?.taskId === task.id
				? model.workspace.projectId
				: undefined
			: task.project_id
		const project = projectId ? model.projects.find((entry) => entry.id === projectId)?.name : undefined
		const directory = latest?.working_directory || task.default_working_directory || null
		const branch = taskBranch(task)
		const owner = task.resource_owner_user_id
		const { host } = model
		const { membersMap } = model.members
		const people = taskPeople(owner, [
			task.created_by,
			...sessions.map((session) => session.created_by),
			...model.artifactAuthors.concat(model.diffAuthors),
		])
		return h.dl
			.attrs({ 'aria-label': 'Task details' })
			.class('task-details')
			.children(
				project ? Detail(h, { key: 'project', term: 'Project', children: [project] }) : null,
				directory
					? Detail(h, {
							key: 'directory',
							term: 'Directory',
							children: [
								h.button
									.attrs({ type: 'button', title: `${directory}\nCopy path` })
									.class('task-detail-copy')
									.on('click', TaskDetailsMessage.ClickedCopyDirectory({ directory }))
									.children(shortPath(directory, 30)),
							],
						})
					: null,
				branch
					? Detail(h, {
							key: 'branch',
							term: 'Branch',
							children: [h.span.attrs({ title: branch }).children(branch)],
						})
					: null,
				host ? Detail(h, { key: 'host', term: 'Host', children: [host.name] }) : null,
				WorkflowDetail(h, {
					props: { taskId: h.props.taskId },
					onEmit: { RequestedToast: ({ text }) => TaskDetailsMessage.RequestedToastWorkflow({ text }) },
				}),
				task.ticket_id
					? Detail(h, {
							key: 'ticket',
							term: 'Ticket',
							children: [
								task.ticket_url
									? h.a
											.attrs({ href: task.ticket_url, target: '_blank', rel: 'noreferrer' })
											.children(task.ticket_id)
									: task.ticket_id,
							],
						})
					: null,
				Detail(h, {
					key: 'owner',
					term: 'Owner',
					children: [Person(h, { key: `owner-${owner}`, userId: owner, member: membersMap.get(owner) })],
				}),
				people.length > 0
					? Detail(h, {
							key: 'people',
							term: 'People',
							children: [
								h.span
									.class('task-people')
									.children(
										people.map((id) =>
											Person(h, { key: `person-${id}`, userId: id, member: membersMap.get(id) }),
										),
									),
							],
						})
					: null,
				Detail(h, { key: 'created', term: 'Created', children: [formatAgo(toMs(task.created_at))] }),
			)
	},
})

const latestSession = (sessions: ReturnType<typeof taskOf>['sessions']) =>
	sessions.filter((session) => !session.archived).at(-1) ?? sessions.at(-1) ?? null
