import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { KanbanColumns } from '@humanlayer/ui/components/kanban'
import { KanbanBoard, KanbanColumn } from '@humanlayer/ui/components/kanban/KanbanBoard.ui'
import { TaskViewControls } from '@humanlayer/ui/components/task-view-controls.ui'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { heldStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { getInitials } from '@humanlayer/ui/lib/comment-utils'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { archiveTaskWithCleanup } from '@/actions/archiveTaskWithCleanup'
import { ForceArchiveConfirmDialog } from '@/components/ForceArchiveConfirmDialog.ui'
import { WiredKanbanCard, type WiredKanbanCardPaletteIcons } from '@/components/kanban/WiredKanbanCard.ui'
import { RenameTaskDialog } from '@/components/RenameTaskDialog.ui'
import { AuthBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { readApi } from '@/effect-ui/query.ui'
import { archiveBindingStream, readArchiveBinding } from '@/hooks/hotkeys/useArchiveHotkey.ui'
import { useCommandPaletteStore } from '@/hooks/stores/commandPaletteStore'
import { useKanbanFocusStore } from '@/hooks/stores/kanbanFocusStore'
import type { ArchiveKeybinding } from '@/hooks/stores/settingsStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { useTaskViewPreferencesStore } from '@/hooks/stores/taskViewPreferencesStore'
import type { UseKanbanColumnsResult } from '@/hooks/useKanbanColumns'
import { kanbanColumnsStream } from '@/hooks/useKanbanColumns.ui'
import {
	kanbanHotkeyStream,
	kanbanHotkeysEnabled,
	KanbanHotkeyAction,
	runKanbanHotkeyAction,
} from '@/hooks/useKanbanHotkeys.ui'
import { buildTaskActions } from '@/hooks/useTaskActions'
import { captureException } from '@/integrations/sentry/sentry'
import { buildKanbanColumns } from '@/lib/kanban/columnEngine'
import { createMouseMoveHandler } from '@/lib/mouse-move-handler'

export const WiredBoardTasksViewProps = Schema.Struct({
	// The palette's icons are React components until the palette is ported: the React adapter passes them in.
	paletteIcons: Schema.optional(opaque<WiredKanbanCardPaletteIcons>()),
})

const TaskViewMode = Schema.Literals(['everything', 'mine'])
const TaskViewLayout = Schema.Literals(['list', 'board'])

const WiredBoardTasksViewMessage = UiSchema.TaggedEnum({
	ChangedAuth: { userId: Schema.NullOr(Schema.String), isAdmin: Schema.Boolean },
	ChangedPreferences: {
		mode: TaskViewMode,
		selectedUserIds: Schema.Array(Schema.String),
		grouped: Schema.Boolean,
	},
	ChangedArchiveBinding: { binding: opaque<ArchiveKeybinding>() },
	ChangedCommandPaletteOpen: { isOpen: Schema.Boolean },
	ChangedForceArchiveAcknowledged: { acknowledged: Schema.Boolean },
	ChangedKanban: { result: opaque<UseKanbanColumnsResult>() },
	PickedLayout: { layout: TaskViewLayout },
	PickedMode: { mode: TaskViewMode },
	UpdatedSelection: { selectedUserIds: Schema.Array(Schema.String) },
	ToggledGrouped: { grouped: Schema.Boolean },
	RequestedArchiveTask: { taskId: Schema.String },
	RequestedRenameTask: { taskId: Schema.String },
	RequestedForceArchiveTask: { taskId: Schema.String },
	RequestedForceRenameTask: { taskId: Schema.String },
	PressedKanbanHotkey: { action: opaque<KanbanHotkeyAction>() },
	ConfirmedForceArchive: {},
	RequestedCloseForceArchiveDialog: {},
	SavedRename: { taskId: Schema.String, name: Schema.String },
	RequestedCloseRenameDialog: {},
})

// What `useKanbanColumns` returns before its reads arrive: the empty board.
const emptyKanban = (): UseKanbanColumnsResult => ({
	columns: buildKanbanColumns({
		tasks: [],
		unreadSessionIds: new Set(),
		resolveOwner: () => ({ initials: getInitials(undefined), avatarUrl: undefined }),
	}),
	userOptions: [],
	totalCards: 0,
	totalTaskCount: 0,
	isReady: false,
	ownerByTaskId: new Map(),
	sessionIdsByTaskId: new Map(),
})

const taskActionsNow = () => {
	const sync = readBridge(SyncBridge)
	const syncInternal = readBridge(SyncInternalBridge)
	if (sync === null || syncInternal === null) {
		return null
	}
	return buildTaskActions(sync, syncInternal, readApi().client)
}

const titleOf = (columns: KanbanColumns, taskId: string) =>
	columns.flatMap((column) => column.cards).find((card) => card.id === taskId)?.title ?? ''

// Archive body: resolve the name, run the optimistic cascade + undo toast, then keep keyboard focus moving as the card
// disappears. No ownership guard: the caller decides who may archive.
const ArchiveBoardTask = Command.make(
	'app/sessions-page/ArchiveBoardTask',
	{ args: { taskId: Schema.String, columns: opaque<KanbanColumns>(), sessionIds: Schema.Array(Schema.String) } },
	({ taskId, columns, sessionIds }) =>
		Effect.suspend(() => {
			const taskActions = taskActionsNow()
			if (taskActions === null) {
				return Effect.die(new Error('useTaskActions must be used within a SyncProvider'))
			}
			return Effect.sync(() => {
				archiveTaskWithCleanup({
					taskActions,
					taskId,
					taskName: titleOf(columns, taskId),
					archived: true,
					sessionIds: [...sessionIds],
				})

				if (useKanbanFocusStore.getState().focusedTaskId === taskId) {
					useKanbanFocusStore.getState().focusAfterTaskRemoved(columns, taskId)
				}
			})
		}).pipe(Effect.as(Component.noop)),
)

const AcknowledgeForceArchive = Command.make('app/sessions-page/AcknowledgeForceArchive', {}, () =>
	Effect.sync(() => {
		useSettingsStore.getState().acknowledgeForceArchive()
	}).pipe(Effect.as(Component.noop)),
)

// The optimistic name-only rename, shared by owner and admin rename; a failed write toasts and reports.
const RenameBoardTask = Command.make(
	'app/sessions-page/RenameBoardTask',
	{ args: { taskId: Schema.String, name: Schema.String } },
	({ taskId, name }) =>
		Effect.suspend(() => {
			const taskActions = taskActionsNow()
			if (taskActions === null) {
				return Effect.die(new Error('useTaskActions must be used within a SyncProvider'))
			}
			return Effect.sync(() => {
				const transaction = taskActions.updateTaskName({ taskId, name })
				void transaction.isPersisted.promise.catch((error: unknown) => {
					toast.error('Failed to update task name')
					captureException(error, { extra: { action: 'renameTask', taskId } })
				})
			})
		}).pipe(Effect.as(Component.noop)),
)

const RunKanbanHotkey = Command.make(
	'app/sessions-page/RunKanbanHotkey',
	{ args: { action: opaque<KanbanHotkeyAction>(), columns: opaque<KanbanColumns>() } },
	({ action, columns }) => runKanbanHotkeyAction(action, columns).pipe(Effect.as(Component.noop)),
)

const ChangeLayout = Command.make(
	'app/sessions-page/ChangeLayout',
	{ args: { layout: TaskViewLayout } },
	({ layout }) =>
		Effect.sync(() => {
			useTaskViewPreferencesStore.getState().setLayout(layout)
		}).pipe(Effect.as(Component.noop)),
)

const ChangeMode = Command.make('app/sessions-page/ChangeMode', { args: { mode: TaskViewMode } }, ({ mode }) =>
	Effect.sync(() => {
		useTaskViewPreferencesStore.getState().setMode(mode)
		useTaskViewPreferencesStore.getState().setSelectedUserIds([])
	}).pipe(Effect.as(Component.noop)),
)

const ChangeSelection = Command.make(
	'app/sessions-page/ChangeSelection',
	{ args: { selectedUserIds: Schema.Array(Schema.String) } },
	({ selectedUserIds }) =>
		Effect.sync(() => {
			useTaskViewPreferencesStore.getState().setSelectedUserIds([...selectedUserIds])
		}).pipe(Effect.as(Component.noop)),
)

const ChangeGrouped = Command.make(
	'app/sessions-page/ChangeGrouped',
	{ args: { grouped: Schema.Boolean } },
	({ grouped }) =>
		Effect.sync(() => {
			useTaskViewPreferencesStore.getState().setGrouped(grouped)
		}).pipe(Effect.as(Component.noop)),
)

const userIdNow = () => (hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null)
const isAdminNow = () => (hasBridge(AuthBridge) ? (readBridge(AuthBridge).roles?.includes('admin') ?? false) : false)

// Mouse-driven focus, set up once for the board's lifetime. Until the pointer actually moves, focus stays keyboard-driven
// so cards don't light up from an incidental hover on mount/scroll. Focus is intentionally NOT cleared on leaving
// (ENG-2749): on return the persisted focus is re-asserted as keyboard-driven.
const mouseFocusStream = () =>
	heldStream({
		hold: () => {
			const { focusedTaskId, setFocusedTaskId } = useKanbanFocusStore.getState()
			if (focusedTaskId) {
				setFocusedTaskId(focusedTaskId, 'keyboard')
			}

			const handleMouseMove = createMouseMoveHandler(() => useKanbanFocusStore.getState().enableMouseFocus())
			document.addEventListener('mousemove', handleMouseMove, { passive: true })
			return () => {
				document.removeEventListener('mousemove', handleMouseMove)
			}
		},
	})

const WiredBoardTasksViewDef = Html.component({
	name: 'WiredBoardTasksView',
	props: WiredBoardTasksViewProps,
	model: Schema.Struct({
		userId: Schema.NullOr(Schema.String),
		isAdmin: Schema.Boolean,
		mode: TaskViewMode,
		selectedUserIds: Schema.Array(Schema.String),
		grouped: Schema.Boolean,
		binding: opaque<ArchiveKeybinding>(),
		isCommandPaletteOpen: Schema.Boolean,
		forceArchiveAcknowledged: Schema.Boolean,
		kanban: opaque<UseKanbanColumnsResult>(),
		forceArchiveDialog: Schema.Struct({ taskId: Schema.NullOr(Schema.String), isOpen: Schema.Boolean }),
		renameDialog: Schema.Struct({
			taskId: Schema.NullOr(Schema.String),
			name: Schema.String,
			isOpen: Schema.Boolean,
			// When true, the shared RenameTaskDialog renders the admin-override warning.
			isAdminOverride: Schema.Boolean,
		}),
	}),
	message: WiredBoardTasksViewMessage,
})

const archiveCommandOf = (
	model: { readonly kanban: UseKanbanColumnsResult },
	taskId: string,
): ReturnType<typeof ArchiveBoardTask.make> =>
	ArchiveBoardTask.make({
		taskId,
		columns: model.kanban.columns,
		sessionIds: model.kanban.sessionIdsByTaskId.get(taskId) ?? [],
	})

// Open the shared dialog pre-filled with the card's current title.
const renameDialogOf = (columns: KanbanColumns, taskId: string, isAdminOverride: boolean) => ({
	taskId,
	name: titleOf(columns, taskId),
	isOpen: true,
	isAdminOverride,
})

// Only the owner may archive (mirrors the task table behavior).
const requestedArchiveTask = WiredBoardTasksViewDef.update('RequestedArchiveTask', ($, { taskId }) => {
	const { userId, kanban } = $.model
	if (userId && kanban.ownerByTaskId.get(taskId) !== userId) {
		return $.model
	}
	return $.run(archiveCommandOf($.model, taskId))
})

// Admin force-archive: gate the one-time confirmation modal on the persisted ack.
const requestedForceArchiveTask = WiredBoardTasksViewDef.update('RequestedForceArchiveTask', ($, { taskId }) => {
	if ($.model.forceArchiveAcknowledged) {
		return $.run(archiveCommandOf($.model, taskId))
	}
	return $.evolve({ forceArchiveDialog: { taskId, isOpen: true } })
})

const requestedRenameTask = WiredBoardTasksViewDef.update('RequestedRenameTask', ($, { taskId }) =>
	$.evolve({ renameDialog: renameDialogOf($.model.kanban.columns, taskId, false) }),
)

const requestedForceRenameTask = WiredBoardTasksViewDef.update('RequestedForceRenameTask', ($, { taskId }) =>
	$.evolve({ renameDialog: renameDialogOf($.model.kanban.columns, taskId, true) }),
)

// The `e` and `shift+r` hotkeys are ownership-agnostic: owners act on their own task, admins force-act on one they
// don't own.
const pressedKanbanHotkey = WiredBoardTasksViewDef.update('PressedKanbanHotkey', ($, { action }) => {
	const { userId, isAdmin, kanban } = $.model
	if (KanbanHotkeyAction.$is('ArchiveFocused')(action)) {
		const { taskId } = action
		if (userId ? kanban.ownerByTaskId.get(taskId) === userId : false) {
			return requestedArchiveTask($, WiredBoardTasksViewMessage.RequestedArchiveTask({ taskId }))
		}
		if (isAdmin) {
			return requestedForceArchiveTask($, WiredBoardTasksViewMessage.RequestedForceArchiveTask({ taskId }))
		}
		return $.model
	}
	if (KanbanHotkeyAction.$is('RenameFocused')(action)) {
		const { taskId } = action
		if (userId ? kanban.ownerByTaskId.get(taskId) === userId : false) {
			return requestedRenameTask($, WiredBoardTasksViewMessage.RequestedRenameTask({ taskId }))
		}
		if (isAdmin) {
			return requestedForceRenameTask($, WiredBoardTasksViewMessage.RequestedForceRenameTask({ taskId }))
		}
		return $.model
	}
	return $.run(RunKanbanHotkey.make({ action, columns: kanban.columns }))
})

/**
 * The Board layout of the Tasks tab. Reads/writes `taskViewPreferencesStore`,
 * renders the pure `TaskViewControls` above the pure read-only `KanbanBoard`,
 * pushes the shared task scope into `kanbanColumnsStream`, and runs keyboard
 * navigation (`kanbanHotkeyStream`) that is active only while Board is on screen.
 *
 * The first-run Create Task state is resolved by `TasksTab`, so this view always
 * renders its controls even when the current filter shows nothing.
 *
 * Draw it as `WiredBoardTasksView(h, { props: { paletteIcons? } })`.
 */
export const WiredBoardTasksView = WiredBoardTasksViewDef.make({
	init: () => {
		const preferences = useTaskViewPreferencesStore.getState()
		return {
			userId: userIdNow(),
			isAdmin: isAdminNow(),
			mode: preferences.mode,
			selectedUserIds: preferences.selectedUserIds,
			grouped: preferences.grouped,
			binding: readArchiveBinding(),
			isCommandPaletteOpen: useCommandPaletteStore.getState().isOpen,
			forceArchiveAcknowledged: useSettingsStore.getState().forceArchiveAcknowledged,
			kanban: emptyKanban(),
			forceArchiveDialog: { taskId: null, isOpen: false },
			renameDialog: { taskId: null, name: '', isOpen: false, isAdminOverride: false },
		}
	},
	update: {
		ChangedAuth: ($, { userId, isAdmin }) => $.evolve({ userId, isAdmin }),
		ChangedPreferences: ($, { mode, selectedUserIds, grouped }) => $.evolve({ mode, selectedUserIds, grouped }),
		ChangedArchiveBinding: ($, { binding }) => $.evolve({ binding }),
		ChangedCommandPaletteOpen: ($, { isOpen }) => $.evolve({ isCommandPaletteOpen: isOpen }),
		ChangedForceArchiveAcknowledged: ($, { acknowledged }) => $.evolve({ forceArchiveAcknowledged: acknowledged }),
		ChangedKanban: ($, { result }) => $.evolve({ kanban: result }),
		PickedLayout: ($, { layout }) => $.run(ChangeLayout.make({ layout })),
		PickedMode: ($, { mode }) => $.evolve({ mode, selectedUserIds: [] }).run(ChangeMode.make({ mode })),
		UpdatedSelection: ($, { selectedUserIds }) =>
			$.evolve({ selectedUserIds }).run(ChangeSelection.make({ selectedUserIds })),
		ToggledGrouped: ($, { grouped }) => $.evolve({ grouped }).run(ChangeGrouped.make({ grouped })),
		RequestedArchiveTask: requestedArchiveTask,
		RequestedRenameTask: requestedRenameTask,
		RequestedForceArchiveTask: requestedForceArchiveTask,
		RequestedForceRenameTask: requestedForceRenameTask,
		PressedKanbanHotkey: pressedKanbanHotkey,
		ConfirmedForceArchive: ($) => {
			const { taskId } = $.model.forceArchiveDialog
			return taskId
				? $.run(AcknowledgeForceArchive.make(), archiveCommandOf($.model, taskId))
				: $.run(AcknowledgeForceArchive.make())
		},
		RequestedCloseForceArchiveDialog: ($) =>
			$.evolve({ forceArchiveDialog: (dialog) => ({ ...dialog, isOpen: false }) }),
		SavedRename: ($, { taskId, name }) => $.run(RenameBoardTask.make({ taskId, name })),
		RequestedCloseRenameDialog: ($) => $.evolve({ renameDialog: (dialog) => ({ ...dialog, isOpen: false }) }),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => ({
					userId: auth.user?.id ?? null,
					isAdmin: auth.roles?.includes('admin') ?? false,
				})),
				Stream.changesWith((left, right) => left.userId === right.userId && left.isAdmin === right.isAdmin),
				Stream.map(({ userId, isAdmin }) => WiredBoardTasksViewMessage.ChangedAuth({ userId, isAdmin })),
			),
		),
		Subscription.make(
			'preferences',
			zustandStream(useTaskViewPreferencesStore).pipe(
				Stream.map(({ mode, selectedUserIds, grouped }) =>
					WiredBoardTasksViewMessage.ChangedPreferences({ mode, selectedUserIds, grouped }),
				),
			),
		),
		Subscription.make(
			'archive-binding',
			archiveBindingStream().pipe(
				Stream.map((binding) => WiredBoardTasksViewMessage.ChangedArchiveBinding({ binding })),
			),
		),
		Subscription.make(
			'command-palette-open',
			zustandStream(useCommandPaletteStore, (state) => state.isOpen).pipe(
				Stream.map((isOpen) => WiredBoardTasksViewMessage.ChangedCommandPaletteOpen({ isOpen })),
			),
		),
		Subscription.make(
			'force-archive-acknowledged',
			zustandStream(useSettingsStore, (state) => state.forceArchiveAcknowledged).pipe(
				Stream.map((acknowledged) =>
					WiredBoardTasksViewMessage.ChangedForceArchiveAcknowledged({ acknowledged }),
				),
			),
		),
		// The task query closes over the scope's mode and owners: key it on primitives and rebuild the scope inside.
		Subscription.make(
			'kanban',
			[model.mode, model.selectedUserIds.join(','), model.userId],
			([mode, selectedKey, currentUserId]) =>
				kanbanColumnsStream({
					mode,
					selectedUserIds: selectedKey === '' ? [] : selectedKey.split(','),
					currentUserId,
				}).pipe(Stream.map((result) => WiredBoardTasksViewMessage.ChangedKanban({ result }))),
		),
		kanbanHotkeysEnabled({ isCommandPaletteOpen: model.isCommandPaletteOpen }) &&
			Subscription.make('kanban-hotkeys', [model.binding], ([binding]) =>
				kanbanHotkeyStream({ binding, canArchive: true, canRename: true }).pipe(
					Stream.map((action) => WiredBoardTasksViewMessage.PressedKanbanHotkey({ action })),
				),
			),
		Subscription.make('mouse-focus', mouseFocusStream()),
	],
	view: (h, model) => {
		const { columns, userOptions, totalCards, ownerByTaskId } = model.kanban
		const { userId, isAdmin } = model

		return h.div.class('flex h-full min-h-0 flex-col').children(
			// Board never renders the Grouped toggle, but the row is one shared component and the preference must
			// survive a round trip through Board.
			TaskViewControls(h, {
				layout: 'board',
				mode: model.mode,
				selectedIds: new Set(model.selectedUserIds),
				users: userOptions,
				taskCount: totalCards,
				grouped: model.grouped,
				onLayoutChange: (layout) => WiredBoardTasksViewMessage.PickedLayout({ layout }),
				onModeChange: (mode) => WiredBoardTasksViewMessage.PickedMode({ mode }),
				onSelectionChange: (next) =>
					WiredBoardTasksViewMessage.UpdatedSelection({ selectedUserIds: Array.from(next) }),
				onGroupedChange: (grouped) => WiredBoardTasksViewMessage.ToggledGrouped({ grouped }),
			}),
			h.div.class('min-h-0 flex-1').children(
				KanbanBoard(h).children(
					columns.map((column) =>
						KanbanColumn(h, { title: column.title, count: column.cards.length })
							.key(column.id)
							.children(
								column.cards.map((card) => {
									const isCurrentUserOwner = !!userId && ownerByTaskId.get(card.id) === userId
									const isAdminNonOwner = isAdmin && !!userId && !isCurrentUserOwner
									return WiredKanbanCard(h, {
										key: card.id,
										props: {
											card,
											canArchive: isCurrentUserOwner,
											canRename: isCurrentUserOwner,
											canForceArchive: isAdminNonOwner,
											canForceRename: isAdminNonOwner,
											paletteIcons: h.props.paletteIcons,
										},
										onEmit: {
											RequestedArchiveTask: ({ taskId }) =>
												WiredBoardTasksViewMessage.RequestedArchiveTask({ taskId }),
											RequestedRenameTask: ({ taskId }) =>
												WiredBoardTasksViewMessage.RequestedRenameTask({ taskId }),
											RequestedForceArchiveTask: ({ taskId }) =>
												WiredBoardTasksViewMessage.RequestedForceArchiveTask({ taskId }),
											RequestedForceRenameTask: ({ taskId }) =>
												WiredBoardTasksViewMessage.RequestedForceRenameTask({ taskId }),
										},
									})
								}),
							),
					),
				),
			),
			ForceArchiveConfirmDialog(h, {
				props: { open: model.forceArchiveDialog.isOpen },
				onEmit: {
					Confirmed: () => WiredBoardTasksViewMessage.ConfirmedForceArchive(),
					Cancelled: () => undefined,
					RequestedClose: () => WiredBoardTasksViewMessage.RequestedCloseForceArchiveDialog(),
				},
			}),
			RenameTaskDialog(h, {
				props: {
					taskId: model.renameDialog.taskId,
					currentName: model.renameDialog.name,
					isOpen: model.renameDialog.isOpen,
					isAdminOverride: model.renameDialog.isAdminOverride,
				},
				onEmit: {
					Saved: ({ taskId, name }) => WiredBoardTasksViewMessage.SavedRename({ taskId, name }),
					RequestedClose: () => WiredBoardTasksViewMessage.RequestedCloseRenameDialog(),
				},
			}),
		)
	},
})
