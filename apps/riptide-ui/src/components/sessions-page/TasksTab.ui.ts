import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import type { WiredKanbanCardPaletteIcons } from '@/components/kanban/WiredKanbanCard.ui'
import { OnboardingEmptyState } from '@/components/onboarding/OnboardingEmptyState.ui'
import type { TaskTablePaletteIcons } from '@/components/task-table/TaskTable.ui'
import { navigate } from '@/effect-ui/router.ui'
import { hasAnyOrgTaskStream } from '@/hooks/live-queries/useHasAnyTask.ui'
import type { CommandPaletteAction } from '@/hooks/stores/commandPaletteStore'
import { useTaskViewPreferencesStore } from '@/hooks/stores/taskViewPreferencesStore'
import { commandPaletteSelectionStream } from '@/hooks/useCommandPaletteAction.ui'
import { isDesktop } from '@/lib/utils'

import { WiredBoardTasksView } from './WiredBoardTasksView.ui'
import { WiredListTasksView } from './WiredListTasksView.ui'

type PaletteIcon = CommandPaletteAction['icon']

// The palette's `icon` is a React component until the palette is ported: the React adapter passes them in.
export interface TasksTabPaletteIcons {
	/** The icon of "Tasks: Board view" (`SquareKanban`). */
	readonly switchToBoard: PaletteIcon
	/** The icon of "Tasks: List view" (`List`). */
	readonly switchToList: PaletteIcon
	readonly board: WiredKanbanCardPaletteIcons
	readonly list: TaskTablePaletteIcons
}

export const TasksTabProps = Schema.Struct({
	paletteIcons: Schema.optional(opaque<TasksTabPaletteIcons>()),
})

const TaskViewLayout = Schema.Literals(['list', 'board'])
type TaskViewLayout = typeof TaskViewLayout.Type

const TasksTabMessage = UiSchema.TaggedEnum({
	ChangedLayout: { layout: TaskViewLayout },
	ChangedOrgTasks: { hasTask: Schema.Boolean, isReady: Schema.Boolean },
	SelectedSwitchLayoutPaletteAction: {},
	RequestedCreateTask: { projectId: Schema.optional(Schema.String) },
	RequestedCreateWorkflowTask: { projectId: Schema.optional(Schema.String) },
})

const SetLayout = Command.make('app/sessions-page/SetTasksLayout', { args: { layout: TaskViewLayout } }, ({ layout }) =>
	Effect.sync(() => {
		useTaskViewPreferencesStore.getState().setLayout(layout)
	}).pipe(Effect.as(Component.noop)),
)

// Onboarding actions open Launcher V3 with the matching workflow selected.
const CreateFirstTask = Command.make(
	'app/sessions-page/CreateFirstTask',
	{ args: { projectId: Schema.optional(Schema.String) } },
	({ projectId }) =>
		navigate({ to: '/tasks/new', search: { workflow: 'freeform', projectId } }).pipe(Effect.as(Component.noop)),
)

const CreateWorkflowTask = Command.make(
	'app/sessions-page/CreateWorkflowTask',
	{ args: { projectId: Schema.optional(Schema.String) } },
	({ projectId }) =>
		navigate({ to: '/tasks/new', search: { workflow: 'outline_only', showWorkflow: true, projectId } }).pipe(
			Effect.as(Component.noop),
		),
)

const otherLayout = (layout: TaskViewLayout): TaskViewLayout => (layout === 'list' ? 'board' : 'list')

/**
 * The Tasks tab shell. It reads the persisted layout, resolves the first-run Create Task state once for both layouts,
 * and mounts exactly one wired layout: the unmounted one runs no query. Draw it as `TasksTab(h, { props: { paletteIcons? } })`.
 */
export const TasksTab = Html.component({
	name: 'TasksTab',
	props: TasksTabProps,
	model: Schema.Struct({
		layout: TaskViewLayout,
		// `useHasAnyOrgTask()`: not ready until the live query reported.
		hasTask: Schema.Boolean,
		isReady: Schema.Boolean,
	}),
	message: TasksTabMessage,
	restore: false,
}).make({
	init: () => ({ layout: useTaskViewPreferencesStore.getState().layout, hasTask: false, isReady: false }),
	update: {
		ChangedLayout: ($, { layout }) => $.evolve({ layout }),
		ChangedOrgTasks: ($, { hasTask, isReady }) => $.evolve({ hasTask, isReady }),
		SelectedSwitchLayoutPaletteAction: ($) => {
			const layout = otherLayout($.model.layout)
			return $.evolve({ layout }).run(SetLayout.make({ layout }))
		},
		RequestedCreateTask: ($, { projectId }) => $.run(CreateFirstTask.make({ projectId })),
		RequestedCreateWorkflowTask: ($, { projectId }) => $.run(CreateWorkflowTask.make({ projectId })),
	},
	subscriptions: ({ props, model }) => [
		Subscription.make(
			'layout',
			zustandStream(useTaskViewPreferencesStore, (state) => state.layout).pipe(
				Stream.map((layout) => TasksTabMessage.ChangedLayout({ layout })),
			),
		),
		Subscription.make(
			'org-tasks',
			hasAnyOrgTaskStream().pipe(
				Stream.map((read) =>
					TasksTabMessage.ChangedOrgTasks({ hasTask: (read.data?.length ?? 0) > 0, isReady: read.isReady }),
				),
			),
		),
		// One palette action, always naming the layout you are not in. It writes the preference rather than navigating:
		// the layout is not a route.
		Subscription.make('palette-switch-layout', [model.layout], ([layout]) =>
			commandPaletteSelectionStream(
				{
					id: 'tasks-switch-layout',
					label: layout === 'list' ? 'Tasks: Board view' : 'Tasks: List view',
					icon: layout === 'list' ? props.paletteIcons?.switchToBoard : props.paletteIcons?.switchToList,
				},
				() => TasksTabMessage.SelectedSwitchLayoutPaletteAction(),
			),
		),
	],
	view: (h, model) => {
		// Desktop first-run empty state: no active task exists at all (independent of the active scope), so show a Create
		// Task call to action instead of an empty board or table. A filter that empties the view keeps its controls.
		if (isDesktop() && model.isReady && !model.hasTask) {
			return h.div.class('flex h-full min-h-0 flex-col').children(
				OnboardingEmptyState(h, {
					onCreateTask: (projectId) => TasksTabMessage.RequestedCreateTask({ projectId }),
					onCreateWorkflowTask: (projectId) => TasksTabMessage.RequestedCreateWorkflowTask({ projectId }),
				}),
			)
		}
		return model.layout === 'list'
			? WiredListTasksView(h, { props: { paletteIcons: h.props.paletteIcons?.list } })
			: WiredBoardTasksView(h, { props: { paletteIcons: h.props.paletteIcons?.board } })
	},
})
