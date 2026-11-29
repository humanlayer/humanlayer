import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import type { TableTask } from '@/components/task-table/TaskTable'
import { TaskTable, type TaskTablePaletteIcons } from '@/components/task-table/TaskTable.ui'

export const ArchivedTasksTabProps = Schema.Struct({
	tasks: opaque<TableTask[]>(),
	// The palette's icons are React components until the palette is ported: the React adapter passes them in.
	paletteIcons: Schema.optional(opaque<TaskTablePaletteIcons>()),
})

// `onActivateTask`, `onFocusArchivedTask` and `onBlurArchivedTask`: the events carry the task's id, and the caller looks
// the `TableTask` up in the list it passed.
export const ArchivedTasksTabEvents = UiSchema.TaggedEnum({
	ClickedTask: { taskId: Schema.String },
	EnteredTask: { taskId: Schema.String },
	LeftTask: {},
})

const ArchivedTasksTabMessage = UiSchema.TaggedEnum({
	ClickedTaskRow: { taskId: Schema.String },
	EnteredTaskRow: { taskId: Schema.String },
	LeftTaskRow: {},
})

/**
 * The archived tasks table with the store-backed `archived-task` focus cursor, or its empty state. It offers no row
 * actions: the action menu is hidden and there is no archive, create session or permissions handler.
 *
 * Draw it as `ArchivedTasksTab(h, { props: { tasks, paletteIcons? }, onEmit: { ...the tab's events } })`.
 */
export const ArchivedTasksTab = Html.component({
	name: 'ArchivedTasksTab',
	props: ArchivedTasksTabProps,
	model: Schema.Struct({}),
	message: ArchivedTasksTabMessage,
	events: ArchivedTasksTabEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedTaskRow: ($, { taskId }) => $.emit(ArchivedTasksTabEvents.ClickedTask({ taskId })),
		EnteredTaskRow: ($, { taskId }) => $.emit(ArchivedTasksTabEvents.EnteredTask({ taskId })),
		LeftTaskRow: ($) => $.emit(ArchivedTasksTabEvents.LeftTask()),
	},
	view: (h) => {
		const { tasks, paletteIcons } = h.props
		if (tasks.length === 0) {
			return h.div
				.class('flex items-center justify-center h-full text-muted-foreground')
				.children('No archived tasks')
		}
		return TaskTable(h, {
			props: {
				tasks,
				focus: { mode: 'store', cursor: 'archived-task' },
				hideLiveIndicators: false,
				hideActionMenu: true,
				canArchive: false,
				canCreateSession: false,
				canManagePermissions: false,
				paletteIcons,
			},
			onEmit: {
				ClickedRow: ({ taskId }) => ArchivedTasksTabMessage.ClickedTaskRow({ taskId }),
				EnteredRow: ({ taskId }) => ArchivedTasksTabMessage.EnteredTaskRow({ taskId }),
				LeftRow: () => ArchivedTasksTabMessage.LeftTaskRow(),
				RequestedArchiveTask: () => undefined,
				RequestedCreateSession: () => undefined,
				RequestedManagePermissions: () => undefined,
			},
		})
	},
})
