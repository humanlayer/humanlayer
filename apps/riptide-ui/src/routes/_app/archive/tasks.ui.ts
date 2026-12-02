import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { ArchivedTasksTab } from '@/components/sessions-page/ArchivedTasksTab.ui'
import type { TableTask } from '@/components/task-table/TaskTable.ui'
import { AuthBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { readApi } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { minimalistLayoutStream } from '@/hooks/use-minimalist-layout.ui'
import { buildTaskActions } from '@/hooks/useTaskActions'
import { type TasksByRecencyState, tasksByRecencyStream } from '@/hooks/useTasksByRecency.ui'

const ArchivedTasksRouteMessage = UiSchema.TaggedEnum({
	ChangedMinimalistLayout: { minimalist: Schema.Boolean },
})

const RedirectToArchivedSettings = Command.make('app/archive/RedirectToArchivedSettings', { args: {} }, () =>
	navigate({ to: '/settings/archived', replace: true }).pipe(Effect.as(Component.noop)),
)

const ArchivedTasksPageMessage = UiSchema.TaggedEnum({
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedTasks: { state: opaque<TasksByRecencyState>() },
	ChangedHasFocusedTask: { hasFocusedTask: Schema.Boolean },
	PressedEscape: {},
	PressedJ: {},
	PressedK: {},
	PressedEnter: {},
	ClickedTaskRow: { taskId: Schema.String },
	EnteredTaskRow: { taskId: Schema.String },
})

interface ActivatableTask {
	readonly id: string
	readonly name: string
	readonly isDraft: boolean
}

const ActivatableTaskSchema = Schema.Struct({ id: Schema.String, name: Schema.String, isDraft: Schema.Boolean })

const archivedTableTasksOf = (state: TasksByRecencyState) =>
	state.tasks.map((t) => ({
		...t,
		lastActivityAt: t.latestSessionActivity ? new Date(Number(t.latestSessionActivity)).toISOString() : '',
		created_at: Number(t.created_at),
	}))

const activatableOf = (task: { id: string; name: string; is_draft?: boolean }): ActivatableTask => ({
	id: task.id,
	name: task.name,
	isDraft: task.is_draft === true,
})

const focusTask = (taskId: string) => {
	useFocusStore.getState().setFocusedArchivedTaskId(taskId, 'keyboard')
}

const taskActionsNow = () => {
	const sync = readBridge(SyncBridge)
	const syncInternal = readBridge(SyncInternalBridge)
	if (sync === null || syncInternal === null) {
		return null
	}
	return buildTaskActions(sync, syncInternal, readApi().client)
}

// `handleActivateTask`: a draft is unarchived and reopens in the launcher; any other task opens.
const activateTask = (task: ActivatableTask): Effect.Effect<void> => {
	if (!task.isDraft) {
		return navigate({ to: '/tasks/$taskId', params: { taskId: task.id }, search: { from: 'archive-tasks' } })
	}
	return Effect.suspend(() => {
		const taskActions = taskActionsNow()
		if (taskActions === null) {
			return Effect.die(new Error('useTaskActions must be used within a SyncProvider'))
		}
		return Effect.sync(() => {
			// Unarchive the draft before navigating
			taskActions.archiveTask({
				taskId: task.id,
				archived: false,
				cascadeToSessions: false,
			})
			toast.success('Draft restored', {
				description: task.name || 'Untitled Draft',
			})
		}).pipe(Effect.andThen(navigate({ to: '/tasks/new', search: { draftId: task.id } })))
	})
}

// Escape - Navigate back to the default task home
const NavigateBack = Command.make('app/archive/NavigateBackFromArchivedTasks', { args: {} }, () =>
	Effect.suspend(() => {
		if (window.history.length > 1) {
			window.history.back()
			return Effect.void
		}
		return navigate({ to: '/sessions' })
	}).pipe(Effect.as(Component.noop)),
)

// j - Navigate down. Wraps to the first item after the last.
const FocusNextTask = Command.make(
	'app/archive/FocusNextArchivedTask',
	{ args: { ids: Schema.Array(Schema.String) } },
	({ ids }) =>
		Effect.sync(() => {
			const first = ids[0]
			if (first === undefined) {
				return
			}
			const focusedArchivedTaskId = useFocusStore.getState().focusedArchivedTaskId
			if (!focusedArchivedTaskId) {
				focusTask(first)
				return
			}
			const currentIndex = ids.indexOf(focusedArchivedTaskId)
			const nextId = ids[currentIndex >= ids.length - 1 ? 0 : currentIndex + 1]
			if (nextId === undefined) {
				return
			}
			focusTask(nextId)
		}).pipe(Effect.as(Component.noop)),
)

// k - Navigate up. Wraps to the last item before the first.
const FocusPreviousTask = Command.make(
	'app/archive/FocusPreviousArchivedTask',
	{ args: { ids: Schema.Array(Schema.String) } },
	({ ids }) =>
		Effect.sync(() => {
			const last = ids[ids.length - 1]
			if (last === undefined) {
				return
			}
			const focusedArchivedTaskId = useFocusStore.getState().focusedArchivedTaskId
			if (!focusedArchivedTaskId) {
				focusTask(last)
				return
			}
			const currentIndex = ids.indexOf(focusedArchivedTaskId)
			const previousId = ids[currentIndex <= 0 ? ids.length - 1 : currentIndex - 1]
			if (previousId === undefined) {
				return
			}
			focusTask(previousId)
		}).pipe(Effect.as(Component.noop)),
)

// Enter - Activate focused task
const ActivateFocusedTask = Command.make(
	'app/archive/ActivateFocusedArchivedTask',
	{ args: { tasks: Schema.Array(ActivatableTaskSchema) } },
	({ tasks }) =>
		Effect.suspend(() => {
			const focusedArchivedTaskId = useFocusStore.getState().focusedArchivedTaskId
			if (!focusedArchivedTaskId) {
				return Effect.void
			}
			const task = tasks.find((candidate) => candidate.id === focusedArchivedTaskId)
			return task ? activateTask(task) : Effect.void
		}).pipe(Effect.as(Component.noop)),
)

const ActivateTask = Command.make(
	'app/archive/ActivateArchivedTask',
	{ args: { task: ActivatableTaskSchema } },
	({ task }) => activateTask(task).pipe(Effect.as(Component.noop)),
)

// The row under the pointer takes the focus unless the keyboard moved it last.
const FocusTaskUnderPointer = Command.make(
	'app/archive/FocusArchivedTaskUnderPointer',
	{ args: { taskId: Schema.String } },
	({ taskId }) =>
		Effect.sync(() => {
			if (useFocusStore.getState().focusSource !== 'mouse') {
				return
			}
			useFocusStore.getState().setFocusedArchivedTaskId(taskId, 'mouse')
		}).pipe(Effect.as(Component.noop)),
)

const ArchivedTasksPage = Html.component({
	name: 'ArchivedTasksPage',
	props: Schema.Struct({}),
	model: Schema.Struct({
		userId: Schema.NullOr(Schema.String),
		tasksState: opaque<TasksByRecencyState>(),
		hasFocusedTask: Schema.Boolean,
	}),
	message: ArchivedTasksPageMessage,
}).make({
	init: () => ({
		userId: hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null,
		tasksState: { isReady: false, tasks: [] },
		hasFocusedTask: useFocusStore.getState().focusedArchivedTaskId !== null,
	}),
	update: {
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedTasks: ($, { state }) => $.evolve({ tasksState: state }),
		ChangedHasFocusedTask: ($, { hasFocusedTask }) => $.evolve({ hasFocusedTask }),
		PressedEscape: ($) => $.run(NavigateBack.make({})),
		PressedJ: ($) =>
			$.run(FocusNextTask.make({ ids: archivedTableTasksOf($.model.tasksState).map((task) => task.id) })),
		PressedK: ($) =>
			$.run(FocusPreviousTask.make({ ids: archivedTableTasksOf($.model.tasksState).map((task) => task.id) })),
		PressedEnter: ($) =>
			$.run(ActivateFocusedTask.make({ tasks: archivedTableTasksOf($.model.tasksState).map(activatableOf) })),
		ClickedTaskRow: ($, { taskId }) => {
			const task = archivedTableTasksOf($.model.tasksState).find((candidate) => candidate.id === taskId)
			return task ? $.run(ActivateTask.make({ task: activatableOf(task) })) : $.model
		},
		EnteredTaskRow: ($, { taskId }) => $.run(FocusTaskUnderPointer.make({ taskId })),
	},
	subscriptions: ($) => [
		Subscription.make(
			'archive-tasks-scope',
			hotkeyScopeStream({ scope: HOTKEY_SCOPES.ARCHIVE_TASKS, componentName: 'ArchivedTasksPage' }),
		),
		Subscription.make(
			'user-id',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ user }) => user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => ArchivedTasksPageMessage.ChangedUserId({ userId })),
			),
		),
		Subscription.make('archived-tasks', [$.model.userId], ([userId]) =>
			tasksByRecencyStream({ archived: true, ownedOnly: true, userId }).pipe(
				Stream.map((state) => ArchivedTasksPageMessage.ChangedTasks({ state })),
			),
		),
		Subscription.make(
			'focused-archived-task',
			zustandStream(useFocusStore, (state) => state.focusedArchivedTaskId !== null).pipe(
				Stream.map((hasFocusedTask) => ArchivedTasksPageMessage.ChangedHasFocusedTask({ hasFocusedTask })),
			),
		),
		// Escape - Navigate back to the default task home
		Subscription.make(
			'hotkey:escape',
			hotkeyStream('Escape', { scopes: [HOTKEY_SCOPES.ARCHIVE_TASKS], preventDefault: true }).pipe(
				Stream.map(() => ArchivedTasksPageMessage.PressedEscape()),
			),
		),
		// j - Navigate down
		$.model.tasksState.tasks.length > 0 &&
			Subscription.make(
				'hotkey:j',
				hotkeyStream('j', { scopes: [HOTKEY_SCOPES.ARCHIVE_TASKS], preventDefault: true }).pipe(
					Stream.map(() => ArchivedTasksPageMessage.PressedJ()),
				),
			),
		// k - Navigate up
		$.model.tasksState.tasks.length > 0 &&
			Subscription.make(
				'hotkey:k',
				hotkeyStream('k', { scopes: [HOTKEY_SCOPES.ARCHIVE_TASKS], preventDefault: true }).pipe(
					Stream.map(() => ArchivedTasksPageMessage.PressedK()),
				),
			),
		// Enter - Activate focused task
		$.model.hasFocusedTask &&
			Subscription.make(
				'hotkey:enter',
				hotkeyStream('enter', { scopes: [HOTKEY_SCOPES.ARCHIVE_TASKS], preventDefault: true }).pipe(
					Stream.map(() => ArchivedTasksPageMessage.PressedEnter()),
				),
			),
	],
	view: (h, model) =>
		h.div.class('flex flex-col h-full').children(
			ArchivedTasksTab(h, {
				// SAFETY: the rows carry every `TableTask` field; the hook's extra fields ride along as they did in React.
				props: { tasks: archivedTableTasksOf(model.tasksState) as TableTask[] },
				onEmit: {
					ClickedTask: ({ taskId }) => ArchivedTasksPageMessage.ClickedTaskRow({ taskId }),
					EnteredTask: ({ taskId }) => ArchivedTasksPageMessage.EnteredTaskRow({ taskId }),
					LeftTask: () => undefined,
				},
			}),
		),
})

// The minimalist layout keeps its archive in settings: it is sent on to `/settings/archived` (replacing the entry), and the standard layout draws the archived tasks page.
export const ArchivedTasksRoute = Html.component({
	name: 'ArchivedTasksRoute',
	props: Schema.Struct({}),
	// `null` until the layout setting is known, so the page does not mount for a frame in the minimalist layout.
	model: Schema.Struct({ minimalist: Schema.NullOr(Schema.Boolean) }),
	message: ArchivedTasksRouteMessage,
}).make({
	init: () => ({ minimalist: null }),
	update: {
		ChangedMinimalistLayout: ($, { minimalist }) =>
			minimalist && $.model.minimalist !== true
				? $.evolve({ minimalist }).run(RedirectToArchivedSettings.make({}))
				: $.evolve({ minimalist }),
	},
	subscriptions: () => [
		Subscription.make(
			'minimalist',
			minimalistLayoutStream().pipe(
				Stream.map((minimalist) => ArchivedTasksRouteMessage.ChangedMinimalistLayout({ minimalist })),
			),
		),
	],
	view: (h, { minimalist }) => (minimalist === false ? ArchivedTasksPage(h, { props: {} }) : h.text('')),
})
