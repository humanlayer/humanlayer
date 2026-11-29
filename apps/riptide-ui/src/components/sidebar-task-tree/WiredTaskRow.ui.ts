import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { TaskRow } from '@humanlayer/ui/components/sidebar/TaskRow.ui'
import type { SidebarTask } from '@humanlayer/ui/components/sidebar/types'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { eq } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { focusMainAndReleaseSpatialDomFocus } from '@/components/keyboard-focus-transfer'
import { PermissionsDialog } from '@/components/PermissionsDialog.ui'
import { RenameTaskDialog } from '@/components/RenameTaskDialog.ui'
import { AuthBridge, RouterBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { readApi } from '@/effect-ui/query.ui'
import { navigate, routerStateStream } from '@/effect-ui/router.ui'
import type { CommandPaletteAction } from '@/hooks/stores/commandPaletteStore'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { useSidebarStore } from '@/hooks/stores/sidebarStore'
import { archiveTaskAction } from '@/hooks/useArchiveActions.ui'
import { commandPaletteSelectionStream } from '@/hooks/useCommandPaletteAction.ui'
import { buildTaskActions } from '@/hooks/useTaskActions'
import { captureException } from '@/integrations/sentry/sentry'
import { copyTaskDeepLink } from '@/utils/sharing-links'

import { projectTaskDisclosure, useProjectTaskDisclosure } from '../project-sidebar/project-task-disclosure'
import { WiredSessionRow } from './WiredSessionRow.ui'

type PaletteIcon = NonNullable<CommandPaletteAction['icon']>

export const WiredTaskRowProps = Schema.Struct({
	task: opaque<SidebarTask & { historySessions?: SidebarTask['sessions'] }>(),
	allSessionIds: Schema.optional(Schema.Array(Schema.String)),
	projectTree: Schema.optional(Schema.Boolean),
	// React's `leadingIcon` node comes in the `leadingIcon` slot; this says whether the parent passed one, as `TaskRow` styles the name by it.
	hasLeadingIcon: Schema.optional(Schema.Boolean),
	// The palette's `icon` is a React component until the palette is ported: the caller passes the FolderArchive icon in, and the Archive icon for the session rows.
	paletteIcon: Schema.optional(opaque<PaletteIcon>()),
	sessionPaletteIcon: Schema.optional(opaque<PaletteIcon>()),
})

const WiredTaskRowMessage = UiSchema.TaggedEnum({
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedRouteTaskId: { taskId: Schema.NullOr(Schema.String) },
	ChangedRouteSessionId: { sessionId: Schema.NullOr(Schema.String) },
	ChangedRouteSessionTaskId: { taskId: Schema.NullOr(Schema.String) },
	ChangedFocused: { isFocused: Schema.Boolean },
	ChangedPersistedExpanded: { expanded: Schema.Boolean },
	ChangedManualDisclosure: { manual: Schema.NullOr(Schema.Boolean) },
	ChangedShowTaskPhaseLabels: { show: Schema.Boolean },
	ToggledTaskRowOpen: { open: Schema.Boolean },
	SelectedTaskRow: {},
	RequestedCreateSession: {},
	RenamedTaskRow: {},
	OpenedTaskRowPermissions: {},
	CopiedTaskRowDeepLink: {},
	ArchivedTaskRow: {},
	SelectedArchivePaletteAction: {},
	SavedRenameTaskDialog: { taskId: Schema.String, name: Schema.String },
	RequestedCloseRenameTaskDialog: {},
	RequestedClosePermissionsDialog: {},
})

const userIdNow = (): string | null => (hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null)

const TASK_ROUTE_ID = '/_app/tasks/$taskId'
const SESSION_ROUTE_ID = '/_app/sessions/$sessionId'

const paramOf = (params: unknown, name: string): string | null => {
	if (typeof params !== 'object' || params === null) {
		return null
	}
	const value: unknown = Reflect.get(params, name)
	return typeof value === 'string' ? value : null
}

// `useMatch({ from: routeId, shouldThrow: false })?.params[name]`.
const matchParamOf = (
	state: { readonly matches: ReadonlyArray<{ readonly routeId: string; readonly params: unknown }> },
	routeId: string,
	name: string,
): string | null => paramOf(state.matches.find((match) => match.routeId === routeId)?.params, name)

const routeParamNow = (routeId: string, name: string): string | null =>
	hasBridge(RouterBridge) ? matchParamOf(readBridge(RouterBridge).state, routeId, name) : null

const routeParamStream = (routeId: string, name: string) =>
	routerStateStream((state) => matchParamOf(state, routeId, name))

const taskActionsNow = () => {
	const sync = readBridge(SyncBridge)
	const syncInternal = readBridge(SyncInternalBridge)
	if (sync === null || syncInternal === null) {
		throw new Error('useSync must be used within a SyncProvider')
	}
	return buildTaskActions(sync, syncInternal, readApi().client)
}

// `useSessionRows`: the task the open session belongs to, which opens that task's row.
const routeSessionTaskIdStream = (sessionId: string | null) =>
	syncLiveQueryStream((q, { sessionsCollection }) => {
		if (sessionId === null) {
			return undefined
		}
		return q
			.from({ sessions: sessionsCollection })
			.where(({ sessions }) => eq(sessions.id, sessionId))
			.select(({ sessions }) => ({ taskId: sessions.task_id }))
	}).pipe(
		Stream.map((read) => read.data?.[0]?.taskId ?? null),
		Stream.changes,
	)

const SetTaskOpen = Command.make(
	'app/sidebar-task-tree/SetTaskRowOpen',
	{ args: { taskId: Schema.String, open: Schema.Boolean, projectTree: Schema.Boolean } },
	({ taskId, open, projectTree }) =>
		Effect.sync(() => {
			if (projectTree) {
				useProjectTaskDisclosure.getState().setOpen(taskId, open)
				return
			}
			const sidebar = useSidebarStore.getState()
			if (open) {
				sidebar.expandTask(taskId)
			} else {
				sidebar.collapseTask(taskId)
			}
		}).pipe(Effect.as(Component.noop)),
)

const SelectTask = Command.make(
	'app/sidebar-task-tree/SelectTaskRow',
	{ args: { taskId: Schema.String } },
	({ taskId }) =>
		Effect.sync(() => useSidebarStore.getState().expandTask(taskId)).pipe(
			Effect.andThen(navigate({ to: '/tasks/$taskId', params: { taskId } })),
			Effect.andThen(Effect.sync(() => focusMainAndReleaseSpatialDomFocus())),
			Effect.as(Component.noop),
		),
)

const CreateSession = Command.make(
	'app/sidebar-task-tree/CreateTaskRowSession',
	{ args: { taskId: Schema.String } },
	({ taskId }) => navigate({ to: '/sessions/draft', search: { taskId } }).pipe(Effect.as(Component.noop)),
)

const CopyTaskDeepLink = Command.make(
	'app/sidebar-task-tree/CopyTaskRowDeepLink',
	{ args: { taskId: Schema.String } },
	({ taskId }) => Effect.tryPromise(() => copyTaskDeepLink(taskId)).pipe(Effect.ignore, Effect.as(Component.noop)),
)

const ArchiveTask = Command.make(
	'app/sidebar-task-tree/ArchiveTaskRow',
	{
		args: {
			taskId: Schema.String,
			name: Schema.String,
			ownerUserId: Schema.NullOr(Schema.String),
			sessionIds: Schema.Array(Schema.String),
		},
	},
	({ taskId, name, ownerUserId, sessionIds }) =>
		archiveTaskAction({ id: taskId, name, ownerUserId, sessionIds: [...sessionIds] }).pipe(
			Effect.as(Component.noop),
		),
)

const SaveTaskName = Command.make(
	'app/sidebar-task-tree/SaveTaskRowName',
	{ args: { taskId: Schema.String, name: Schema.String } },
	({ taskId, name }) =>
		Effect.tryPromise(() => taskActionsNow().updateTaskName({ taskId, name }).isPersisted.promise).pipe(
			Effect.matchEffect({
				onSuccess: () => Effect.void,
				onFailure: (error) =>
					Effect.sync(() => {
						toast.error('Failed to update task name')
						captureException(error.cause, { extra: { action: 'updateTaskName', taskId } })
					}),
			}),
			Effect.as(Component.noop),
		),
)

const WiredTaskRowModel = Schema.Struct({
	userId: Schema.NullOr(Schema.String),
	routeTaskId: Schema.NullOr(Schema.String),
	routeSessionId: Schema.NullOr(Schema.String),
	routeSessionTaskId: Schema.NullOr(Schema.String),
	isFocused: Schema.Boolean,
	isPersistedExpanded: Schema.Boolean,
	manual: Schema.NullOr(Schema.Boolean),
	showTaskPhaseLabels: Schema.Boolean,
	renameOpen: Schema.Boolean,
	permissionsOpen: Schema.Boolean,
})

const isTaskFocused = (focused: ReturnType<typeof useFocusStore.getState>['focusedSidebarItem'], taskId: string) =>
	focused?.type === 'task' && focused.id === taskId

const archiveCommandOf = ($: { readonly props: typeof WiredTaskRowProps.Type }) => {
	const { task, allSessionIds } = $.props
	return ArchiveTask.make({
		taskId: task.id,
		name: task.name,
		ownerUserId: task.ownerUserId ?? null,
		sessionIds: allSessionIds ?? task.sessions.map((session) => session.id),
	})
}

const canArchiveOf = (model: { readonly userId: string | null }, task: SidebarTask): boolean =>
	Boolean(model.userId && task.ownerUserId === model.userId)

/**
 * A task row of the sidebar tree: it follows the open route and the keyboard focus, opens and closes its sessions, and
 * archives, renames, shares and copies the link of its task. React drew a fragment of the row and two dialogs; the one
 * `contents` box encloses them, as `WiredSessionRow` does. `wrapRow` of the React props is not ported: no caller passes it.
 * Draw it as
 * `WiredTaskRow(h, { key: task.id, props: { task, allSessionIds?, projectTree?, hasLeadingIcon?, paletteIcon?, sessionPaletteIcon? }, slots: { leadingIcon? } })`.
 */
export const WiredTaskRow = Html.component({
	name: 'WiredTaskRow',
	props: WiredTaskRowProps,
	model: WiredTaskRowModel,
	message: WiredTaskRowMessage,
	slots: ['leadingIcon'],
	restore: false,
}).make({
	init: ({ props }) => ({
		userId: userIdNow(),
		routeTaskId: routeParamNow(TASK_ROUTE_ID, 'taskId'),
		routeSessionId: routeParamNow(SESSION_ROUTE_ID, 'sessionId'),
		routeSessionTaskId: null,
		isFocused: isTaskFocused(useFocusStore.getState().focusedSidebarItem, props.task.id),
		isPersistedExpanded: useSidebarStore.getState().expandedTaskIds.includes(props.task.id),
		manual: useProjectTaskDisclosure.getState().manual[props.task.id] ?? null,
		showTaskPhaseLabels: useSettingsStore.getState().showTaskPhaseLabels,
		renameOpen: false,
		permissionsOpen: false,
	}),
	update: {
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedRouteTaskId: ($, { taskId }) => $.evolve({ routeTaskId: taskId }),
		ChangedRouteSessionId: ($, { sessionId }) => $.evolve({ routeSessionId: sessionId }),
		ChangedRouteSessionTaskId: ($, { taskId }) => $.evolve({ routeSessionTaskId: taskId }),
		ChangedFocused: ($, { isFocused }) => $.evolve({ isFocused }),
		ChangedPersistedExpanded: ($, { expanded }) => $.evolve({ isPersistedExpanded: expanded }),
		ChangedManualDisclosure: ($, { manual }) => $.evolve({ manual }),
		ChangedShowTaskPhaseLabels: ($, { show }) => $.evolve({ showTaskPhaseLabels: show }),
		ToggledTaskRowOpen: ($, { open }) =>
			$.run(
				SetTaskOpen.make({
					taskId: $.props.task.id,
					open,
					projectTree: $.props.projectTree ?? false,
				}),
			),
		SelectedTaskRow: ($) => $.run(SelectTask.make({ taskId: $.props.task.id })),
		RequestedCreateSession: ($) => $.run(CreateSession.make({ taskId: $.props.task.id })),
		RenamedTaskRow: ($) => $.evolve({ renameOpen: true }),
		OpenedTaskRowPermissions: ($) => $.evolve({ permissionsOpen: true }),
		CopiedTaskRowDeepLink: ($) => $.run(CopyTaskDeepLink.make({ taskId: $.props.task.id })),
		ArchivedTaskRow: ($) => $.run(archiveCommandOf($)),
		SelectedArchivePaletteAction: ($) => $.run(archiveCommandOf($)),
		SavedRenameTaskDialog: ($, { taskId, name }) => $.run(SaveTaskName.make({ taskId, name })),
		RequestedCloseRenameTaskDialog: ($) => $.evolve({ renameOpen: false }),
		RequestedClosePermissionsDialog: ($) => $.evolve({ permissionsOpen: false }),
	},
	subscriptions: ({ props, model }) => [
		Subscription.make(
			'user-id',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ user }) => user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => WiredTaskRowMessage.ChangedUserId({ userId })),
			),
		),
		Subscription.make(
			'route-task-id',
			routeParamStream(TASK_ROUTE_ID, 'taskId').pipe(
				Stream.map((taskId) => WiredTaskRowMessage.ChangedRouteTaskId({ taskId })),
			),
		),
		Subscription.make(
			'route-session-id',
			routeParamStream(SESSION_ROUTE_ID, 'sessionId').pipe(
				Stream.map((sessionId) => WiredTaskRowMessage.ChangedRouteSessionId({ sessionId })),
			),
		),
		Subscription.make('route-session-task', [model.routeSessionId], ([sessionId]) =>
			routeSessionTaskIdStream(sessionId).pipe(
				Stream.map((taskId) => WiredTaskRowMessage.ChangedRouteSessionTaskId({ taskId })),
			),
		),
		Subscription.make('focused', [props.task.id], ([taskId]) =>
			zustandStream(useFocusStore, (state) => isTaskFocused(state.focusedSidebarItem, taskId)).pipe(
				Stream.map((isFocused) => WiredTaskRowMessage.ChangedFocused({ isFocused })),
			),
		),
		Subscription.make('persisted-expanded', [props.task.id], ([taskId]) =>
			zustandStream(useSidebarStore, (state) => state.expandedTaskIds.includes(taskId)).pipe(
				Stream.map((expanded) => WiredTaskRowMessage.ChangedPersistedExpanded({ expanded })),
			),
		),
		Subscription.make('manual-disclosure', [props.task.id], ([taskId]) =>
			zustandStream(useProjectTaskDisclosure, (state) => state.manual[taskId] ?? null).pipe(
				Stream.map((manual) => WiredTaskRowMessage.ChangedManualDisclosure({ manual })),
			),
		),
		Subscription.make(
			'show-task-phase-labels',
			zustandStream(useSettingsStore, (state) => state.showTaskPhaseLabels).pipe(
				Stream.map((show) => WiredTaskRowMessage.ChangedShowTaskPhaseLabels({ show })),
			),
		),
		model.isFocused &&
			canArchiveOf(model, props.task) &&
			Subscription.make(
				'palette-archive-task',
				commandPaletteSelectionStream(
					{ id: 'archive-task', label: 'Archive Task', icon: props.paletteIcon, shortcut: 'E' },
					() => WiredTaskRowMessage.SelectedArchivePaletteAction(),
				),
			),
	],
	view: (h, model) => {
		const { task, projectTree = false, hasLeadingIcon = false, sessionPaletteIcon } = h.props
		const isSelected = model.routeTaskId === task.id && model.routeSessionId === null
		const automatic = model.isPersistedExpanded || model.routeSessionTaskId === task.id
		const disclosure = projectTaskDisclosure(task, model.manual ?? undefined, automatic)
		const isExpanded = projectTree ? disclosure.open : automatic
		const visibleSessions = projectTree ? disclosure.sessions : task.sessions
		const canArchive = canArchiveOf(model, task)
		return h.div.class('contents').children(
			TaskRow(h, {
				key: task.id,
				task: projectTree ? { ...task, sessions: task.historySessions ?? task.sessions } : task,
				leadingIcon: hasLeadingIcon ? h.slots.leadingIcon : undefined,
				projectTree,
				isSelected,
				isFocused: model.isFocused,
				showTaskPhaseLabels: model.showTaskPhaseLabels,
				// The row's own constant in React.
				showTaskStatusIndicator: true,
				open: isExpanded,
				onOpenChange: (open) => WiredTaskRowMessage.ToggledTaskRowOpen({ open }),
				onSelect: WiredTaskRowMessage.SelectedTaskRow(),
				onCreateSession: WiredTaskRowMessage.RequestedCreateSession(),
				onRename: WiredTaskRowMessage.RenamedTaskRow(),
				onOpenPermissions: WiredTaskRowMessage.OpenedTaskRowPermissions(),
				onCopyDeepLink: WiredTaskRowMessage.CopiedTaskRowDeepLink(),
				onArchive: canArchive ? WiredTaskRowMessage.ArchivedTaskRow() : undefined,
				children: visibleSessions.map((session) =>
					WiredSessionRow(h, {
						key: session.id,
						props: { session, taskId: task.id, projectTree, paletteIcon: sessionPaletteIcon },
					}),
				),
			}),
			RenameTaskDialog(h, {
				props: { taskId: task.id, currentName: task.name, isOpen: model.renameOpen },
				onEmit: {
					Saved: ({ taskId, name }) => WiredTaskRowMessage.SavedRenameTaskDialog({ taskId, name }),
					RequestedClose: () => WiredTaskRowMessage.RequestedCloseRenameTaskDialog(),
				},
			}),
			PermissionsDialog(h, {
				props: { taskId: task.id, isOpen: model.permissionsOpen },
				onEmit: { RequestedClose: () => WiredTaskRowMessage.RequestedClosePermissionsDialog() },
			}),
		)
	},
})
