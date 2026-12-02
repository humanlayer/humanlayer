import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import type { SessionLabel } from '@humanlayer/ui/components/session-label-badge.ui'
import { Tabs, TabsContent, TabsList, TabsRoot, TabsTrigger } from '@humanlayer/ui/components/tabs.ui'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { Plus, Users } from 'lucide'

import type { SessionsRouteTab, SessionsRouteTo } from '@/components/sessions-page/sessionsRoute'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { navigate } from '@/effect-ui/router.ui'
import type { TaskHasNextStepResult } from '@/hooks/live-queries/useTaskHasNextStep.ui'
import { taskHasNextStepStream } from '@/hooks/live-queries/useTaskHasNextStep.ui'
import { taskMostProgressedLabelStream } from '@/hooks/live-queries/useTaskMostProgressedLabel.ui'
import type { TaskStatuses } from '@/hooks/live-queries/useTaskStatuses.ui'
import { taskStatusesStream } from '@/hooks/live-queries/useTaskStatuses.ui'
import type { TaskWithActivity } from '@/hooks/useTasksByRecency.ui'
import { tasksByRecencyStream } from '@/hooks/useTasksByRecency.ui'
import type { TaskStatus } from '@/mobile/components/pure/MobileTaskRow.ui'
import { MobileTaskRow } from '@/mobile/components/pure/MobileTaskRow.ui'
import { MobileAppLayout } from '@/mobile/layouts/MobileAppLayout.ui'
import type { MobileTasksTab } from '@/mobile/pages/pure/MobileTasksListPage.ui'

export function computeTaskStatus(
	statuses: {
		needsApprovalCount: number
		mostRecentSessionFailed: boolean
		lostCount: number
		runningCount: number
		pendingCount: number
		interruptRequestedCount: number
	},
	hasNextStep: boolean,
): TaskStatus {
	if (statuses.needsApprovalCount > 0) {
		return 'needs_approval'
	}
	if (statuses.mostRecentSessionFailed) {
		return 'failed'
	}
	if (statuses.lostCount > 0) {
		return 'lost'
	}
	if (statuses.runningCount > 0) {
		return 'running'
	}
	if (statuses.pendingCount > 0) {
		return 'pending'
	}
	if (statuses.interruptRequestedCount > 0) {
		return 'interrupt_requested'
	}
	if (hasNextStep) {
		return 'has_next_step'
	}
	return 'idle'
}

const NO_STATUSES: TaskStatuses = {
	needsApprovalCount: 0,
	mostRecentSessionFailed: false,
	lostCount: 0,
	runningCount: 0,
	pendingCount: 0,
	waitingForWorkspaceCount: 0,
	interruptRequestedCount: 0,
	isReady: false,
}

const WiredMobileTaskRowMessage = UiSchema.TaggedEnum({
	ChangedLabel: { label: Schema.NullOr(opaque<SessionLabel>()) },
	ChangedNextStep: { next: opaque<TaskHasNextStepResult>() },
	ChangedStatuses: { statuses: opaque<TaskStatuses>() },
	ClickedRow: {},
})

const WiredMobileTaskRowEvents = UiSchema.TaggedEnum({ Selected: { taskId: Schema.String } })

// Per-task wired row: resolves the label and status streams for one task, then draws the pure `MobileTaskRow` with a computed status.
// Draw it as `WiredMobileTaskRow(h, { key: task.id, props: { taskId, taskName, sessionCount }, onEmit: { Selected: ({ taskId }) => msg } })`.
const WiredMobileTaskRow = Html.component({
	name: 'WiredMobileTaskRow',
	props: Schema.Struct({ taskId: Schema.String, taskName: Schema.String, sessionCount: Schema.Number }),
	model: Schema.Struct({
		label: Schema.NullOr(opaque<SessionLabel>()),
		hasNextStep: Schema.Boolean,
		statuses: opaque<TaskStatuses>(),
	}),
	message: WiredMobileTaskRowMessage,
	events: WiredMobileTaskRowEvents,
}).make({
	init: () => ({ label: null, hasNextStep: false, statuses: NO_STATUSES }),
	update: {
		ChangedLabel: ($, { label }) => $.evolve({ label }),
		ChangedNextStep: ($, { next }) => $.evolve({ hasNextStep: next.hasNextStep }),
		ChangedStatuses: ($, { statuses }) => $.evolve({ statuses }),
		ClickedRow: ($) => $.emit(WiredMobileTaskRowEvents.Selected({ taskId: $.props.taskId })),
	},
	subscriptions: ($) => [
		Subscription.make('task-label', [$.props.taskId], ([taskId]) =>
			taskMostProgressedLabelStream(taskId).pipe(
				Stream.map(({ label }) => WiredMobileTaskRowMessage.ChangedLabel({ label })),
			),
		),
		Subscription.make('task-next-step', [$.props.taskId], ([taskId]) =>
			taskHasNextStepStream(taskId).pipe(
				Stream.map((next) => WiredMobileTaskRowMessage.ChangedNextStep({ next })),
			),
		),
		Subscription.make('task-statuses', [$.props.taskId], ([taskId]) =>
			taskStatusesStream(taskId).pipe(
				Stream.map((statuses) => WiredMobileTaskRowMessage.ChangedStatuses({ statuses })),
			),
		),
	],
	view: (h, model) =>
		MobileTaskRow(h, {
			taskName: h.props.taskName,
			label: model.label ?? undefined,
			sessionCount: h.props.sessionCount,
			status: computeTaskStatus(model.statuses, model.hasNextStep),
		}).on('click', WiredMobileTaskRowMessage.ClickedRow()),
})

const TABS = [{ value: 'my-tasks' }, { value: 'shared-tasks' }]

const toTab = (value: string): MobileTasksTab => (value === 'shared-tasks' ? 'shared-tasks' : 'my-tasks')

const WiredMobileTasksListPageMessage = UiSchema.TaggedEnum({
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedMyTasks: { tasks: opaque<TaskWithActivity[]>() },
	ChangedAllTasks: { tasks: opaque<TaskWithActivity[]>() },
	SelectedTab: { tab: Schema.Literals(['my-tasks', 'shared-tasks']) },
	SelectedTask: { taskId: Schema.String },
	ClickedNewTask: {},
})

const NavigateToTab = Command.make(
	'app/mobile/NavigateToTasksTab',
	{ args: { routeTo: opaque<SessionsRouteTo>(), tab: Schema.Literals(['my-tasks', 'shared-tasks']) } },
	({ routeTo, tab }) =>
		navigate({ to: routeTo, search: { tab: tab === 'shared-tasks' ? 'shared-tasks' : 'tasks' } }).pipe(
			Effect.as(Component.noop),
		),
)

const NavigateToTask = Command.make('app/mobile/NavigateToTask', { args: { taskId: Schema.String } }, ({ taskId }) =>
	navigate({ to: '/tasks/$taskId', params: { taskId } }).pipe(Effect.as(Component.noop)),
)

const NavigateToNewTask = Command.make('app/mobile/NavigateToNewTask', { args: {} }, () =>
	navigate({ to: '/tasks/new' }).pipe(Effect.as(Component.noop)),
)

// Wired mobile tasks list page.
// Two tabs synced to the same `tab` search param the desktop sessions page uses:
//   My Tasks: same ownership filter as the desktop tasks tab
//   Shared Tasks: teammates' tasks, same filter as the desktop shared tasks tab
// Draw it as `WiredMobileTasksListPage(h, { props: { tab, routeTo } })`.
export const WiredMobileTasksListPage = Html.component({
	name: 'WiredMobileTasksListPage',
	props: Schema.Struct({ tab: opaque<SessionsRouteTab>(), routeTo: opaque<SessionsRouteTo>() }),
	model: Schema.Struct({
		userId: Schema.NullOr(Schema.String),
		myTasks: opaque<TaskWithActivity[]>(),
		allTasks: opaque<TaskWithActivity[]>(),
	}),
	message: WiredMobileTasksListPageMessage,
}).make({
	init: () => ({
		userId: hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null,
		myTasks: [],
		allTasks: [],
	}),
	update: {
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedMyTasks: ($, { tasks }) => $.evolve({ myTasks: tasks }),
		ChangedAllTasks: ($, { tasks }) => $.evolve({ allTasks: tasks }),
		SelectedTab: ($, { tab }) => $.run(NavigateToTab.make({ routeTo: $.props.routeTo, tab })),
		SelectedTask: ($, { taskId }) => $.run(NavigateToTask.make({ taskId })),
		ClickedNewTask: ($) => $.run(NavigateToNewTask.make({})),
	},
	subscriptions: ($) => [
		Subscription.make(
			'user-id',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ user }) => user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => WiredMobileTasksListPageMessage.ChangedUserId({ userId })),
			),
		),
		// Same filter as desktop sessions list tasks tab: owned tasks + shared tasks where the current user has a session
		Subscription.make('my-tasks', [$.model.userId], ([userId]) =>
			tasksByRecencyStream({ includeSessionsCreatedBy: userId }).pipe(
				Stream.map(({ tasks }) => WiredMobileTasksListPageMessage.ChangedMyTasks({ tasks })),
			),
		),
		// Same filter as desktop shared tasks tab: all visible tasks, minus the ones the current user owns
		Subscription.make('all-tasks', [$.model.userId], ([userId]) =>
			tasksByRecencyStream({ ownedOnly: false, userId }).pipe(
				Stream.map(({ tasks }) => WiredMobileTasksListPageMessage.ChangedAllTasks({ tasks })),
			),
		),
	],
	view: (h, { userId, myTasks, allTasks }) => {
		const activeTab: MobileTasksTab = h.props.tab === 'shared-tasks' ? 'shared-tasks' : 'my-tasks'
		const sharedTasks = userId === null ? [] : allTasks.filter((t) => t.resource_owner_user_id !== userId)

		const taskRows = (tasks: TaskWithActivity[]) =>
			h.div.class('divide-y divide-border').children(
				tasks.map((task) =>
					WiredMobileTaskRow(h, {
						key: task.id,
						props: { taskId: task.id, taskName: task.name, sessionCount: task.sessionCount },
						onEmit: { Selected: ({ taskId }) => WiredMobileTasksListPageMessage.SelectedTask({ taskId }) },
					}),
				),
			)

		const newTaskButton = (class_?: string) =>
			Button(h, { size: 'sm', class: class_ })
				.on('click', WiredMobileTasksListPageMessage.ClickedNewTask())
				.children(Icon(h, 'Plus', Plus, { class: 'h-4 w-4 mr-1' }), 'New Task')

		return MobileAppLayout(h, {
			slots: {
				children: [
					Tabs(h, {
						props: { value: activeTab, tabs: TABS },
						onEmit: {
							Selected: ({ value }) => WiredMobileTasksListPageMessage.SelectedTab({ tab: toTab(value) }),
						},
						view: (tabs) =>
							TabsRoot(h, tabs, { class: 'flex min-h-0 flex-1 flex-col gap-0' }).children(
								h.div
									.class('shrink-0 border-b border-border px-4 py-2')
									.children(
										TabsList(h, tabs, { class: 'grid h-10 w-full grid-cols-2' }).children(
											TabsTrigger(h, tabs, { value: 'my-tasks' }).children('My Tasks'),
											TabsTrigger(h, tabs, { value: 'shared-tasks' }).children('Shared Tasks'),
										),
									),
								TabsContent(h, tabs, {
									value: 'my-tasks',
									class: 'mt-0 min-h-0 flex-1 overflow-y-auto overscroll-contain',
								})?.children(
									myTasks.length === 0
										? h.div
												.class(
													'flex flex-col items-center justify-center h-full px-6 text-center gap-4',
												)
												.children(
													h.p
														.class('text-sm text-muted-foreground')
														.children('No tasks yet.'),
													newTaskButton(),
												)
										: taskRows(myTasks),
								),
								TabsContent(h, tabs, {
									value: 'shared-tasks',
									class: 'mt-0 min-h-0 flex-1 overflow-y-auto overscroll-contain',
								})?.children(
									sharedTasks.length === 0
										? h.div
												.class(
													'flex flex-col items-center justify-center h-full px-6 text-center gap-2',
												)
												.children(
													Icon(h, 'Users', Users, {
														class: 'h-8 w-8 text-muted-foreground opacity-50',
													}),
													h.p.class('text-sm font-medium').children('No shared tasks'),
													h.p
														.class('text-sm text-muted-foreground')
														.children('Tasks shared by your teammates will appear here'),
												)
										: taskRows(sharedTasks),
								),
							),
					}),
					activeTab === 'my-tasks' &&
						myTasks.length > 0 &&
						h.div.class('shrink-0 px-4 py-3 border-t border-border').children(newTaskButton('w-full')),
				],
			},
		})
	},
})
