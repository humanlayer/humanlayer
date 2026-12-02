import { Command, Component, Subscription, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { eq } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'

import { HotkeyScopeBoundary } from '@/components/HotkeyScopeBoundary.ui'
import type { TableTask } from '@/components/task-table/TaskTable'
import { TaskTable } from '@/components/task-table/TaskTable.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { useFocusStore } from '@/hooks/stores/focusStore'
import type { OrgMember } from '@/hooks/useOrgMembers'
import { orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { TaskTableHotkeyAction, taskTableHotkeyStream } from '@/hooks/useTaskTableHotkeys.ui'

const FocusSource = Schema.NullOr(Schema.Literals(['mouse', 'keyboard']))

const TasksListPageMessage = UiSchema.TaggedEnum({
	ChangedAuth: { isAuthenticatedInOrganization: Schema.Boolean },
	ChangedOrgMembers: { orgMembers: opaque<Map<string, OrgMember>>() },
	ChangedFocus: { focusedTaskId: Schema.NullOr(Schema.String), focusSource: FocusSource },
	ChangedTasks: {
		tasks: opaque<TableTask[]>(),
		isLoading: Schema.Boolean,
		isError: Schema.Boolean,
		isReady: Schema.Boolean,
	},
	ChangedArtifacts: {
		count: Schema.NullOr(Schema.Number),
		isLoading: Schema.Boolean,
		isError: Schema.Boolean,
		isReady: Schema.Boolean,
	},
	PressedFocusNext: {},
	PressedFocusPrevious: {},
	PressedActivate: { taskId: Schema.String },
	ClickedRow: { task: opaque<TableTask>() },
	EnteredRow: { task: opaque<TableTask>() },
	ClickedRetry: {},
})

// `setFocusedTaskId(id, source)` from the focus store.
const FocusTask = Command.make(
	'cloud/tasks-list/FocusTask',
	{ args: { taskId: Schema.String, source: Schema.Literals(['mouse', 'keyboard']) } },
	({ taskId, source }) =>
		Effect.sync(() => {
			useFocusStore.getState().setFocusedTaskId(taskId, source)
			return Component.noop
		}),
)

// `handleActivateTask`.
const ActivateTask = Command.make('cloud/tasks-list/ActivateTask', { args: { taskId: Schema.String } }, ({ taskId }) =>
	navigate({ to: '/tasks/$taskId/artifacts', params: { taskId } }).pipe(Effect.as(Component.noop)),
)

// The Retry button's `window.location.reload()`.
const ReloadPage = Command.make('cloud/tasks-list/ReloadPage', {}, () =>
	Effect.sync(() => {
		window.location.reload()
		return Component.noop
	}),
)

// `focusedTaskId` after j (`step` 1) or k (`step` -1): the first or last task when none is focused, else the neighbour, wrapping.
const steppedTaskId = (tasks: readonly TableTask[], focusedTaskId: string | null, step: 1 | -1): string | null => {
	if (tasks.length === 0) {
		return null
	}
	if (!focusedTaskId) {
		return (step === 1 ? tasks[0] : tasks[tasks.length - 1])?.id ?? null
	}
	const currentIndex = tasks.findIndex((task) => task.id === focusedTaskId)
	let nextIndex = currentIndex + 1
	if (step === 1) {
		nextIndex = currentIndex >= tasks.length - 1 ? 0 : currentIndex + 1
	} else {
		nextIndex = currentIndex <= 0 ? tasks.length - 1 : currentIndex - 1
	}
	return tasks[nextIndex]?.id ?? null
}

type Model = {
	readonly tasks: TableTask[]
	readonly tasksLoading: boolean
	readonly tasksError: boolean
	readonly tasksReady: boolean
	readonly artifactCount: number | null
	readonly artifactsLoading: boolean
	readonly artifactsError: boolean
	readonly artifactsReady: boolean
	readonly isAuthenticatedInOrganization: boolean
}

const shouldRedirectToInstall = (model: Model) =>
	model.isAuthenticatedInOrganization &&
	model.tasks.length === 0 &&
	model.tasksReady &&
	!model.tasksLoading &&
	!model.tasksError &&
	model.artifactCount === 0 &&
	model.artifactsReady &&
	!model.artifactsLoading &&
	!model.artifactsError

const loadingView = <Msg>(h: Html.H<Msg>) =>
	h.div
		.class('flex flex-col items-center justify-center h-full gap-3')
		.children(
			SyncGridAnimation(h, { variant: 'snake', speed: 120, class: 'w-8 text-muted-foreground' }),
			h.p.class('text-sm text-muted-foreground').children('Loading tasks...'),
		)

// The tasks list page: `TasksListPage(h, { props: {} })`.
export const TasksListPage = Html.component({
	name: 'CloudTasksListPage',
	props: Schema.Struct({}),
	model: Schema.Struct({
		// `useLiveQuery` over the tasks, read as the fields the page uses.
		tasks: opaque<TableTask[]>(),
		tasksLoading: Schema.Boolean,
		tasksError: Schema.Boolean,
		tasksReady: Schema.Boolean,
		// `artifacts?.length`: null while the query has no data.
		artifactCount: Schema.NullOr(Schema.Number),
		artifactsLoading: Schema.Boolean,
		artifactsError: Schema.Boolean,
		artifactsReady: Schema.Boolean,
		isAuthenticatedInOrganization: Schema.Boolean,
		orgMembers: opaque<Map<string, OrgMember>>(),
		focusedTaskId: Schema.NullOr(Schema.String),
		focusSource: FocusSource,
	}),
	message: TasksListPageMessage,
	restore: false,
}).make({
	init: () => {
		const auth = readBridge(AuthBridge)
		const { focusedTaskId, focusSource } = useFocusStore.getState()
		return {
			tasks: [],
			tasksLoading: true,
			tasksError: false,
			tasksReady: false,
			artifactCount: null,
			artifactsLoading: true,
			artifactsError: false,
			artifactsReady: false,
			isAuthenticatedInOrganization: !auth.isLoading && !!auth.user && !!auth.organizationId,
			orgMembers: new Map<string, OrgMember>(),
			focusedTaskId,
			focusSource,
		}
	},
	update: {
		ChangedAuth: ($, { isAuthenticatedInOrganization }) => $.evolve({ isAuthenticatedInOrganization }),
		ChangedOrgMembers: ($, { orgMembers }) => $.evolve({ orgMembers }),
		ChangedFocus: ($, { focusedTaskId, focusSource }) => $.evolve({ focusedTaskId, focusSource }),
		ChangedTasks: ($, { tasks, isLoading, isError, isReady }) =>
			$.evolve({ tasks, tasksLoading: isLoading, tasksError: isError, tasksReady: isReady }),
		ChangedArtifacts: ($, { count, isLoading, isError, isReady }) =>
			$.evolve({
				artifactCount: count,
				artifactsLoading: isLoading,
				artifactsError: isError,
				artifactsReady: isReady,
			}),
		PressedFocusNext: ($) => {
			const taskId = steppedTaskId($.model.tasks, $.model.focusedTaskId, 1)
			return taskId === null ? $.model : $.run(FocusTask.make({ taskId, source: 'keyboard' }))
		},
		PressedFocusPrevious: ($) => {
			const taskId = steppedTaskId($.model.tasks, $.model.focusedTaskId, -1)
			return taskId === null ? $.model : $.run(FocusTask.make({ taskId, source: 'keyboard' }))
		},
		// The hook looked the focused task up in the table's tasks and did nothing when it was not there.
		PressedActivate: ($, { taskId }) =>
			$.model.tasks.some((task) => task.id === taskId) ? $.run(ActivateTask.make({ taskId })) : $.model,
		ClickedRow: ($, { task }) => $.run(ActivateTask.make({ taskId: task.id })),
		// `shouldIgnoreMouseEvent()`: a row only takes focus from the pointer while the last focus came from it.
		EnteredRow: ($, { task }) =>
			$.model.focusSource !== 'mouse' ? $.model : $.run(FocusTask.make({ taskId: task.id, source: 'mouse' })),
		ClickedRetry: ($) => $.run(ReloadPage.make({})),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'tasks-list-auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => !auth.isLoading && !!auth.user && !!auth.organizationId),
				Stream.changes,
				Stream.map((isAuthenticatedInOrganization) =>
					TasksListPageMessage.ChangedAuth({ isAuthenticatedInOrganization }),
				),
			),
		),
		Subscription.make(
			'tasks-list-org-members',
			orgMembersStream().pipe(
				Stream.map((state) => TasksListPageMessage.ChangedOrgMembers({ orgMembers: state.membersMap })),
			),
		),
		Subscription.make(
			'tasks-list-focus',
			Stream.merge(
				zustandStream(useFocusStore, (state) => state.focusedTaskId),
				zustandStream(useFocusStore, (state) => state.focusSource),
			).pipe(
				Stream.map(() => {
					const { focusedTaskId, focusSource } = useFocusStore.getState()
					return TasksListPageMessage.ChangedFocus({ focusedTaskId, focusSource })
				}),
			),
		),
		Subscription.make(
			'tasks-list-tasks',
			syncLiveQueryStream((q, sync) =>
				q
					.from({ tasks: sync.tasksCollection })
					.where(({ tasks }) => eq(tasks.archived, false))
					.select(({ tasks }) => ({
						id: tasks.id,
						name: tasks.name,
						created_at: tasks.created_at,
						updated_at: tasks.updated_at,
						resource_owner_user_id: tasks.resource_owner_user_id,
					}))
					.orderBy(({ tasks }) => tasks.updated_at, 'desc'),
			).pipe(
				Stream.map((read) =>
					TasksListPageMessage.ChangedTasks({
						// SAFETY: the select above yields exactly the fields of TableTask.
						tasks: (read.data ?? []) as TableTask[],
						isLoading: read.isLoading,
						isError: read.isError,
						isReady: read.isReady,
					}),
				),
			),
		),
		Subscription.make(
			'tasks-list-artifacts',
			syncLiveQueryStream((q, sync) =>
				q
					.from({ artifacts: sync.artifactsMetadataCollection })
					.select(({ artifacts }) => ({ id: artifacts.id })),
			).pipe(
				Stream.map((read) =>
					TasksListPageMessage.ChangedArtifacts({
						count: read.data?.length ?? null,
						isLoading: read.isLoading,
						isError: read.isError,
						isReady: read.isReady,
					}),
				),
			),
		),
		// `<Navigate to="/install" replace />`: leaves as soon as the page has proven there is nothing to show.
		shouldRedirectToInstall(model) &&
			Subscription.make(
				'tasks-list-redirect-to-install',
				Stream.fromEffect(navigate({ to: '/install', replace: true })).pipe(Stream.drain),
			),
		// `useTaskTableHotkeys`.
		Subscription.make(
			'tasks-list-hotkeys',
			[HOTKEY_SCOPES.TASKS_LIST, model.focusedTaskId],
			([scope, focusedTaskId]) =>
				taskTableHotkeyStream({ scope, focusedTaskId }).pipe(
					Stream.map((action) =>
						TaskTableHotkeyAction.$match(action, {
							FocusNext: () => TasksListPageMessage.PressedFocusNext(),
							FocusPrevious: () => TasksListPageMessage.PressedFocusPrevious(),
							Activate: ({ taskId }) => TasksListPageMessage.PressedActivate({ taskId }),
						}),
					),
				),
		),
	],
	view: (h, model) => {
		const hasNoTasks = model.tasks.length === 0
		const hasNoArtifacts = model.artifactCount === 0
		const hasLoadedTasks = model.tasksReady && !model.tasksLoading
		const hasLoadedArtifacts = model.artifactsReady && !model.artifactsLoading

		if (shouldRedirectToInstall(model)) {
			return View.text('')
		}

		if (
			!model.isAuthenticatedInOrganization ||
			(hasNoTasks && (!hasLoadedTasks || !hasLoadedArtifacts || hasNoArtifacts))
		) {
			return loadingView(h)
		}

		if (hasNoTasks && model.tasksError) {
			return h.div
				.class('flex items-center justify-center h-full')
				.children(
					h.div
						.class('text-center')
						.children(
							h.p.class('text-destructive mb-4').children('Failed to load tasks'),
							h.button
								.class('text-sm text-muted-foreground hover:underline')
								.on('click', TasksListPageMessage.ClickedRetry())
								.children('Retry'),
						),
				)
		}

		return HotkeyScopeBoundary(h, {
			props: { scope: HOTKEY_SCOPES.TASKS_LIST, componentName: 'TasksListPage' },
			slots: {
				children: h.div.class('p-6').children(
					TaskTable(h, {
						props: {
							tasks: model.tasks,
							isLoading: model.tasksLoading,
							focusedTaskId: model.focusedTaskId,
							orgMembers: model.orgMembers,
						},
						onEmit: {
							ClickedRow: ({ task }) => TasksListPageMessage.ClickedRow({ task }),
							EnteredRow: ({ task }) => TasksListPageMessage.EnteredRow({ task }),
							LeftRow: () => undefined,
						},
					}),
				),
			},
		})
	},
})
