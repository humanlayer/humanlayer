import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { TaskViewControls } from '@humanlayer/ui/components/task-view-controls.ui'
import type { UserOption } from '@humanlayer/ui/components/user-multi-select'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { getInitials } from '@humanlayer/ui/lib/comment-utils'
import { eq } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'

import { archiveTaskWithCleanup } from '@/actions/archiveTaskWithCleanup'
import { PermissionsDialog } from '@/components/PermissionsDialog.ui'
import type { TableTask } from '@/components/task-table/TaskTable'
import { TaskTable, type TaskTablePaletteIcons } from '@/components/task-table/TaskTable.ui'
import { AuthBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { readApi } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { archiveBindingStream, readArchiveBinding } from '@/hooks/hotkeys/useArchiveHotkey.ui'
import { unreadTaskIdsStream } from '@/hooks/live-queries/useUnreadTaskIds.ui'
import { useFocusStore } from '@/hooks/stores/focusStore'
import type { ArchiveKeybinding } from '@/hooks/stores/settingsStore'
import { useTaskViewPreferencesStore } from '@/hooks/stores/taskViewPreferencesStore'
import type { OrgMember } from '@/hooks/useOrgMembers'
import { orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { buildTaskActions } from '@/hooks/useTaskActions'
import type { TaskWithActivity } from '@/hooks/useTasksByRecency'
import { type TasksByRecencyState, tasksByRecencyStream } from '@/hooks/useTasksByRecency.ui'
import {
	copyFocusedTaskUrl,
	explainArchiveBinding,
	runTaskTableFocusAction,
	taskTableHotkeyStream,
	TaskTableHotkeyAction,
} from '@/hooks/useTaskTableHotkeys.ui'
import { groupTasksByWorkflow } from '@/lib/tasks/groupTasksByWorkflow'

export const WiredListTasksViewProps = Schema.Struct({
	// The palette's icons are React components until the palette is ported: the React adapter passes them in.
	paletteIcons: Schema.optional(opaque<TaskTablePaletteIcons>()),
})

const TaskViewMode = Schema.Literals(['everything', 'mine'])
const TaskViewLayout = Schema.Literals(['list', 'board'])

// The three fields of a session the archive cascade reads.
interface SessionRef {
	readonly id: string
	readonly task_id: string | null
	readonly archived: boolean
}

const WiredListTasksViewModel = Schema.Struct({
	userId: Schema.NullOr(Schema.String),
	mode: TaskViewMode,
	selectedUserIds: Schema.Array(Schema.String),
	grouped: Schema.Boolean,
	focusedTaskId: Schema.NullOr(Schema.String),
	binding: opaque<ArchiveKeybinding>(),
	tasks: opaque<TaskWithActivity[]>(),
	orgMembers: opaque<Map<string, OrgMember>>(),
	unreadTaskIds: opaque<ReadonlySet<string>>(),
	// Org ACLs mark which tasks are shared with the org.
	sharedTaskIds: opaque<ReadonlySet<string>>(),
	// All visible sessions, used to apply the task archive cascade optimistically. This matches Board: the API cascades
	// every linked session regardless of session owner, so local state should do the same before sync catches up.
	sessions: opaque<ReadonlyArray<SessionRef>>(),
	// Owner choices for the Everything picker. Deliberately independent of the active scope so the dropdown stays stable
	// while owners are selected.
	ownerIds: opaque<ReadonlySet<string>>(),
	permissionsDialog: Schema.Struct({ taskId: Schema.NullOr(Schema.String), isOpen: Schema.Boolean }),
})
type WiredListTasksViewModel = typeof WiredListTasksViewModel.Type

const WiredListTasksViewMessage = UiSchema.TaggedEnum({
	ChangedAuth: { userId: Schema.NullOr(Schema.String) },
	ChangedPreferences: {
		mode: TaskViewMode,
		selectedUserIds: Schema.Array(Schema.String),
		grouped: Schema.Boolean,
	},
	ChangedFocusedTask: { taskId: Schema.NullOr(Schema.String) },
	ChangedArchiveBinding: { binding: opaque<ArchiveKeybinding>() },
	ChangedTasks: { state: opaque<TasksByRecencyState>() },
	ChangedOrgMembers: { membersMap: opaque<Map<string, OrgMember>>() },
	ChangedUnreadTaskIds: { taskIds: opaque<ReadonlySet<string>>() },
	ChangedSharedTaskIds: { taskIds: opaque<ReadonlySet<string>>() },
	ChangedSessions: { sessions: opaque<ReadonlyArray<SessionRef>>() },
	ChangedOwnerIds: { ownerIds: opaque<ReadonlySet<string>>() },
	PickedLayout: { layout: TaskViewLayout },
	PickedMode: { mode: TaskViewMode },
	UpdatedSelection: { selectedUserIds: Schema.Array(Schema.String) },
	ToggledGrouped: { grouped: Schema.Boolean },
	ClickedTaskRow: { taskId: Schema.String },
	EnteredTaskRow: { taskId: Schema.String },
	RequestedArchiveTask: { taskId: Schema.String },
	RequestedCreateSession: { taskId: Schema.String },
	RequestedManagePermissions: { taskId: Schema.String },
	PressedTaskTableHotkey: { action: opaque<TaskTableHotkeyAction>() },
	RequestedClosePermissionsDialog: {},
})

const userIdNow = () => (hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null)

const taskActionsNow = () => {
	const sync = readBridge(SyncBridge)
	const syncInternal = readBridge(SyncInternalBridge)
	if (sync === null || syncInternal === null) {
		return null
	}
	return buildTaskActions(sync, syncInternal, readApi().client)
}

// `handleActivateTask`: a draft reopens in the launcher.
const ActivateTask = Command.make(
	'app/sessions-page/ActivateListTask',
	{ args: { taskId: Schema.String, isDraft: Schema.Boolean } },
	({ taskId, isDraft }) =>
		(isDraft
			? navigate({ to: '/tasks/new', search: { draftId: taskId } })
			: navigate({ to: '/tasks/$taskId', params: { taskId } })
		).pipe(Effect.as(Component.noop)),
)

// `handleFocusTask`: mouse focus is ignored until the mouse has actually moved, so hover can't steal keyboard focus.
const FocusTaskOnMouse = Command.make(
	'app/sessions-page/FocusListTaskOnMouse',
	{ args: { taskId: Schema.String } },
	({ taskId }) =>
		Effect.sync(() => {
			if (useFocusStore.getState().focusSource !== 'mouse') {
				return
			}
			useFocusStore.getState().setFocusedTaskId(taskId, 'mouse')
		}).pipe(Effect.as(Component.noop)),
)

const CreateSessionForTask = Command.make(
	'app/sessions-page/CreateSessionForListTask',
	{ args: { taskId: Schema.String } },
	({ taskId }) => navigate({ to: '/sessions/draft', search: { taskId } }).pipe(Effect.as(Component.noop)),
)

// Archive/unarchive a task with the undo toast, cascading to the task's sessions, then keep keyboard focus moving as the
// row disappears: to the next task, or the previous one at the end.
const ArchiveListTask = Command.make(
	'app/sessions-page/ArchiveListTask',
	{
		args: {
			taskId: Schema.String,
			taskName: Schema.String,
			archived: Schema.Boolean,
			sessionIds: Schema.Array(Schema.String),
			orderedTaskIds: Schema.Array(Schema.String),
		},
	},
	({ taskId, taskName, archived, sessionIds, orderedTaskIds }) =>
		Effect.suspend(() => {
			const taskActions = taskActionsNow()
			if (taskActions === null) {
				return Effect.die(new Error('useTaskActions must be used within a SyncProvider'))
			}
			return Effect.sync(() => {
				archiveTaskWithCleanup({ taskActions, taskId, taskName, archived, sessionIds: [...sessionIds] })

				const currentFocusedTaskId = useFocusStore.getState().focusedTaskId
				if (currentFocusedTaskId === taskId) {
					const currentIndex = orderedTaskIds.indexOf(taskId)
					const nextTaskId = orderedTaskIds[currentIndex + 1] ?? orderedTaskIds[currentIndex - 1]
					useFocusStore.getState().setFocusedTaskId(nextTaskId ?? null, 'keyboard')
				}
			})
		}).pipe(Effect.as(Component.noop)),
)

// j/k, gg and G walk the rows in the order they are rendered, so grouping reorders navigation without the hotkeys
// needing to know about groups.
const RunTaskTableFocus = Command.make(
	'app/sessions-page/RunListTaskTableFocus',
	{ args: { action: opaque<TaskTableHotkeyAction>(), tasks: opaque<ReadonlyArray<TableTask>>() } },
	({ action, tasks }) => runTaskTableFocusAction(action, tasks).pipe(Effect.as(Component.noop)),
)

const CopyFocusedTaskUrl = Command.make(
	'app/sessions-page/CopyListTaskUrl',
	{ args: { taskId: Schema.String, tasks: opaque<ReadonlyArray<TableTask>>() } },
	({ taskId, tasks }) => copyFocusedTaskUrl(tasks, taskId).pipe(Effect.as(Component.noop)),
)

const ExplainArchiveBinding = Command.make('app/sessions-page/ExplainListArchiveBinding', {}, () =>
	explainArchiveBinding.pipe(Effect.as(Component.noop)),
)

const ChangeLayout = Command.make(
	'app/sessions-page/ChangeListLayout',
	{ args: { layout: TaskViewLayout } },
	({ layout }) =>
		Effect.sync(() => {
			useTaskViewPreferencesStore.getState().setLayout(layout)
		}).pipe(Effect.as(Component.noop)),
)

const ChangeMode = Command.make('app/sessions-page/ChangeListMode', { args: { mode: TaskViewMode } }, ({ mode }) =>
	Effect.sync(() => {
		useTaskViewPreferencesStore.getState().setMode(mode)
		useTaskViewPreferencesStore.getState().setSelectedUserIds([])
	}).pipe(Effect.as(Component.noop)),
)

const ChangeSelection = Command.make(
	'app/sessions-page/ChangeListSelection',
	{ args: { selectedUserIds: Schema.Array(Schema.String) } },
	({ selectedUserIds }) =>
		Effect.sync(() => {
			useTaskViewPreferencesStore.getState().setSelectedUserIds([...selectedUserIds])
		}).pipe(Effect.as(Component.noop)),
)

const ChangeGrouped = Command.make(
	'app/sessions-page/ChangeListGrouped',
	{ args: { grouped: Schema.Boolean } },
	({ grouped }) =>
		Effect.sync(() => {
			useTaskViewPreferencesStore.getState().setGrouped(grouped)
		}).pipe(Effect.as(Component.noop)),
)

const sameIds = (left: ReadonlySet<string>, right: ReadonlySet<string>) =>
	left.size === right.size && [...left].every((id) => right.has(id))

const sameSessions = (left: ReadonlyArray<SessionRef>, right: ReadonlyArray<SessionRef>) =>
	left.length === right.length &&
	left.every((session, index) => {
		const other = right[index]
		return (
			other !== undefined &&
			session.id === other.id &&
			session.task_id === other.task_id &&
			session.archived === other.archived
		)
	})

// Org ACLs mark which tasks are shared with the org.
const sharedTaskIdsStream = (): Stream.Stream<ReadonlySet<string>> =>
	syncLiveQueryStream((q, { taskOrganizationAclsCollection }) =>
		q.from({ acls: taskOrganizationAclsCollection }),
	).pipe(
		Stream.map((read): ReadonlySet<string> => new Set((read.data ?? []).map((acl) => acl.task_id))),
		Stream.changesWith(sameIds),
	)

const sessionRefsStream = (): Stream.Stream<ReadonlyArray<SessionRef>> =>
	syncLiveQueryStream((q, { sessionsCollection }) =>
		q.from({ sessions: sessionsCollection }).select(({ sessions }) => ({
			id: sessions.id,
			task_id: sessions.task_id,
			archived: sessions.archived,
		})),
	).pipe(
		Stream.map((read): ReadonlyArray<SessionRef> => read.data ?? []),
		Stream.changesWith(sameSessions),
	)

const ownerIdsStream = (): Stream.Stream<ReadonlySet<string>> =>
	syncLiveQueryStream((q, { tasksCollection }) =>
		q
			.from({ tasks: tasksCollection })
			.where(({ tasks }) => eq(tasks.archived, false))
			.select(({ tasks }) => ({ resource_owner_user_id: tasks.resource_owner_user_id })),
	).pipe(
		Stream.map((read): ReadonlySet<string> => {
			const ownerIds = new Set<string>()
			for (const task of read.data ?? []) {
				if (task.resource_owner_user_id) {
					ownerIds.add(task.resource_owner_user_id)
				}
			}
			return ownerIds
		}),
		Stream.changesWith(sameIds),
	)

const tableTasksOf = (model: WiredListTasksViewModel): TableTask[] =>
	model.tasks.map((task) => ({
		...task,
		lastActivityAt: task.latestSessionActivity ? new Date(Number(task.latestSessionActivity)).toISOString() : '',
		created_at: Number(task.created_at),
		isSharedWithOrg: model.sharedTaskIds.has(task.id),
		isOwner: model.userId ? task.resource_owner_user_id === model.userId : false,
		isUnread: model.unreadTaskIds.has(task.id),
	}))

const groupsOf = (model: WiredListTasksViewModel) => (model.grouped ? groupTasksByWorkflow(model.tasks) : undefined)

// The rows in the order they are rendered.
const navigableTasksOf = (
	tableTasks: ReadonlyArray<TableTask>,
	groups: ReturnType<typeof groupsOf>,
): ReadonlyArray<TableTask> => {
	if (!groups) {
		return tableTasks
	}
	const byId = new Map(tableTasks.map((task) => [task.id, task]))
	return groups.flatMap((group) => group.taskIds.flatMap((id) => byId.get(id) ?? []))
}

const userOptionsOf = (model: WiredListTasksViewModel): UserOption[] => {
	const options: UserOption[] = []
	for (const member of model.orgMembers.values()) {
		const displayName = [member.firstName, member.lastName].filter(Boolean).join(' ') || member.email
		options.push({
			id: member.id,
			name: displayName,
			avatarUrl: member.profilePictureUrl,
			initials: getInitials(displayName),
		})
	}

	return options
		.filter((option) => model.ownerIds.has(option.id) || model.selectedUserIds.includes(option.id))
		.sort((a, b) => a.name.localeCompare(b.name))
}

// Only the owner may archive; the table hides the action for other rows.
const archiveCommandOf = (model: WiredListTasksViewModel, tableTasks: ReadonlyArray<TableTask>, taskId: string) => {
	const task = tableTasks.find((candidate) => candidate.id === taskId)
	if (task === undefined || task.isOwner === false) {
		return null
	}
	const isArchived = task.archived ?? false
	const sessionIds = model.sessions
		.filter((session) => session.task_id === task.id && session.archived === isArchived)
		.map((session) => session.id)
	return ArchiveListTask.make({
		taskId: task.id,
		taskName: task.name,
		archived: !isArchived,
		sessionIds,
		orderedTaskIds: tableTasks.map((candidate) => candidate.id),
	})
}

const activateCommandOf = (tableTasks: ReadonlyArray<TableTask>, taskId: string) => {
	const task = tableTasks.find((candidate) => candidate.id === taskId)
	return task === undefined ? null : ActivateTask.make({ taskId: task.id, isDraft: task.is_draft ?? false })
}

const WiredListTasksViewDef = Html.component({
	name: 'WiredListTasksView',
	props: WiredListTasksViewProps,
	model: WiredListTasksViewModel,
	message: WiredListTasksViewMessage,
})

/**
 * The List layout of the Tasks tab: the same scoped task set the Board shows, rendered as one recency-sorted table. Owns
 * its data, focus, hotkeys, archive-with-undo (cascading to the task's sessions), and the permissions dialog. Archive and
 * share are offered only for rows the user owns.
 *
 * Draw it as `WiredListTasksView(h, { props: { paletteIcons? } })`.
 */
export const WiredListTasksView = WiredListTasksViewDef.make({
	init: () => {
		const preferences = useTaskViewPreferencesStore.getState()
		return {
			userId: userIdNow(),
			mode: preferences.mode,
			selectedUserIds: preferences.selectedUserIds,
			grouped: preferences.grouped,
			focusedTaskId: useFocusStore.getState().focusedTaskId,
			binding: readArchiveBinding(),
			tasks: [],
			orgMembers: new Map(),
			unreadTaskIds: new Set(),
			sharedTaskIds: new Set(),
			sessions: [],
			ownerIds: new Set(),
			permissionsDialog: { taskId: null, isOpen: false },
		}
	},
	update: {
		ChangedAuth: ($, { userId }) => $.evolve({ userId }),
		ChangedPreferences: ($, { mode, selectedUserIds, grouped }) => $.evolve({ mode, selectedUserIds, grouped }),
		ChangedFocusedTask: ($, { taskId }) => $.evolve({ focusedTaskId: taskId }),
		ChangedArchiveBinding: ($, { binding }) => $.evolve({ binding }),
		ChangedTasks: ($, { state }) => $.evolve({ tasks: state.tasks }),
		ChangedOrgMembers: ($, { membersMap }) => $.evolve({ orgMembers: membersMap }),
		ChangedUnreadTaskIds: ($, { taskIds }) => $.evolve({ unreadTaskIds: taskIds }),
		ChangedSharedTaskIds: ($, { taskIds }) => $.evolve({ sharedTaskIds: taskIds }),
		ChangedSessions: ($, { sessions }) => $.evolve({ sessions }),
		ChangedOwnerIds: ($, { ownerIds }) => $.evolve({ ownerIds }),
		PickedLayout: ($, { layout }) => $.run(ChangeLayout.make({ layout })),
		PickedMode: ($, { mode }) => $.evolve({ mode, selectedUserIds: [] }).run(ChangeMode.make({ mode })),
		UpdatedSelection: ($, { selectedUserIds }) =>
			$.evolve({ selectedUserIds }).run(ChangeSelection.make({ selectedUserIds })),
		ToggledGrouped: ($, { grouped }) => $.evolve({ grouped }).run(ChangeGrouped.make({ grouped })),
		ClickedTaskRow: ($, { taskId }) => {
			const command = activateCommandOf(tableTasksOf($.model), taskId)
			return command === null ? $.model : $.run(command)
		},
		EnteredTaskRow: ($, { taskId }) => $.run(FocusTaskOnMouse.make({ taskId })),
		RequestedArchiveTask: ($, { taskId }) => {
			const command = archiveCommandOf($.model, tableTasksOf($.model), taskId)
			return command === null ? $.model : $.run(command)
		},
		RequestedCreateSession: ($, { taskId }) => $.run(CreateSessionForTask.make({ taskId })),
		RequestedManagePermissions: ($, { taskId }) => $.evolve({ permissionsDialog: { taskId, isOpen: true } }),
		PressedTaskTableHotkey: ($, { action }) => {
			const tableTasks = tableTasksOf($.model)
			const tasks = navigableTasksOf(tableTasks, groupsOf($.model))
			return TaskTableHotkeyAction.$match(action, {
				FocusNext: () => $.run(RunTaskTableFocus.make({ action, tasks })),
				FocusPrevious: () => $.run(RunTaskTableFocus.make({ action, tasks })),
				FocusFirst: () => $.run(RunTaskTableFocus.make({ action, tasks })),
				FocusLast: () => $.run(RunTaskTableFocus.make({ action, tasks })),
				Activate: ({ taskId }) => {
					const command = activateCommandOf(tasks, taskId)
					return command === null ? $.model : $.run(command)
				},
				Archive: ({ taskId }) => {
					const command = archiveCommandOf($.model, tableTasks, taskId)
					return command === null ? $.model : $.run(command)
				},
				CopyUrl: ({ taskId }) => $.run(CopyFocusedTaskUrl.make({ taskId, tasks })),
				ExplainArchiveBinding: () => $.run(ExplainArchiveBinding.make()),
			})
		},
		RequestedClosePermissionsDialog: ($) =>
			$.evolve({ permissionsDialog: (dialog) => ({ ...dialog, isOpen: false }) }),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => WiredListTasksViewMessage.ChangedAuth({ userId })),
			),
		),
		Subscription.make(
			'preferences',
			zustandStream(useTaskViewPreferencesStore).pipe(
				Stream.map(({ mode, selectedUserIds, grouped }) =>
					WiredListTasksViewMessage.ChangedPreferences({ mode, selectedUserIds, grouped }),
				),
			),
		),
		Subscription.make(
			'focused-task',
			zustandStream(useFocusStore, (state) => state.focusedTaskId).pipe(
				Stream.map((taskId) => WiredListTasksViewMessage.ChangedFocusedTask({ taskId })),
			),
		),
		Subscription.make(
			'archive-binding',
			archiveBindingStream().pipe(
				Stream.map((binding) => WiredListTasksViewMessage.ChangedArchiveBinding({ binding })),
			),
		),
		// The scope closes over the mode and owners: key it on primitives and rebuild the scope inside.
		Subscription.make(
			'tasks',
			[model.mode, model.selectedUserIds.join(','), model.userId],
			([mode, selectedKey, currentUserId]) =>
				tasksByRecencyStream({
					scope: {
						mode,
						selectedUserIds: selectedKey === '' ? [] : selectedKey.split(','),
						currentUserId,
					},
				}).pipe(Stream.map((state) => WiredListTasksViewMessage.ChangedTasks({ state }))),
		),
		Subscription.make(
			'org-members',
			orgMembersStream().pipe(
				Stream.map(({ membersMap }) => WiredListTasksViewMessage.ChangedOrgMembers({ membersMap })),
			),
		),
		Subscription.make(
			'unread-task-ids',
			unreadTaskIdsStream().pipe(
				Stream.map((taskIds) => WiredListTasksViewMessage.ChangedUnreadTaskIds({ taskIds })),
			),
		),
		Subscription.make(
			'shared-task-ids',
			sharedTaskIdsStream().pipe(
				Stream.map((taskIds) => WiredListTasksViewMessage.ChangedSharedTaskIds({ taskIds })),
			),
		),
		Subscription.make(
			'sessions',
			sessionRefsStream().pipe(Stream.map((sessions) => WiredListTasksViewMessage.ChangedSessions({ sessions }))),
		),
		Subscription.make(
			'owner-ids',
			ownerIdsStream().pipe(Stream.map((ownerIds) => WiredListTasksViewMessage.ChangedOwnerIds({ ownerIds }))),
		),
		Subscription.make(
			'task-table-hotkeys',
			[model.binding, model.tasks.length > 0, model.focusedTaskId !== null],
			([binding, hasTasks, hasFocus]) =>
				taskTableHotkeyStream({ binding, hasTasks, hasFocus, canArchive: true }).pipe(
					Stream.map((action) => WiredListTasksViewMessage.PressedTaskTableHotkey({ action })),
				),
		),
	],
	view: (h, model) => {
		const tableTasks = tableTasksOf(model)
		const permissions = model.permissionsDialog

		return h.div.class('flex h-full min-h-0 flex-col').children(
			TaskViewControls(h, {
				layout: 'list',
				mode: model.mode,
				selectedIds: new Set(model.selectedUserIds),
				users: userOptionsOf(model),
				taskCount: tableTasks.length,
				grouped: model.grouped,
				onLayoutChange: (layout) => WiredListTasksViewMessage.PickedLayout({ layout }),
				onModeChange: (mode) => WiredListTasksViewMessage.PickedMode({ mode }),
				onSelectionChange: (next) =>
					WiredListTasksViewMessage.UpdatedSelection({ selectedUserIds: Array.from(next) }),
				onGroupedChange: (grouped) => WiredListTasksViewMessage.ToggledGrouped({ grouped }),
			}),
			TaskTable(h, {
				props: {
					className: 'min-h-0 flex-1',
					tasks: tableTasks,
					groups: groupsOf(model),
					focus: { mode: 'controlled', focusedTaskId: model.focusedTaskId },
					hideLiveIndicators: false,
					hideActionMenu: false,
					canArchive: true,
					canCreateSession: true,
					canManagePermissions: true,
					orgMembers: model.orgMembers,
					paletteIcons: h.props.paletteIcons,
				},
				onEmit: {
					ClickedRow: ({ taskId }) => WiredListTasksViewMessage.ClickedTaskRow({ taskId }),
					EnteredRow: ({ taskId }) => WiredListTasksViewMessage.EnteredTaskRow({ taskId }),
					LeftRow: () => undefined,
					RequestedArchiveTask: ({ taskId }) => WiredListTasksViewMessage.RequestedArchiveTask({ taskId }),
					RequestedCreateSession: ({ taskId }) =>
						WiredListTasksViewMessage.RequestedCreateSession({ taskId }),
					RequestedManagePermissions: ({ taskId }) =>
						WiredListTasksViewMessage.RequestedManagePermissions({ taskId }),
				},
			}),
			permissions.taskId !== null &&
				PermissionsDialog(h, {
					props: { taskId: permissions.taskId, isOpen: permissions.isOpen },
					onEmit: { RequestedClose: () => WiredListTasksViewMessage.RequestedClosePermissionsDialog() },
				}),
		)
	},
})
