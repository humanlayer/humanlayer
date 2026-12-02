import { Html } from '@effect/ui/html'
import type { WorkspaceState } from '@humanlayer/schemas/effect/workspace'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import type { TaskDiffDatabases, TaskDiffProtocol } from '@/collections/stream/task-diffs'

export type TaskDiffDatabaseStatus = 'loading' | 'ready' | 'unavailable'

/** `probing` until the first stream check answers. */
export type TaskDiffProtocolState = TaskDiffProtocol | 'probing'

export interface TaskDiffResource {
	taskId: string
	organizationId: string
	workspaceId: string | null
	workspaceState: WorkspaceState | null
	databases: TaskDiffDatabases
	filesStatus: TaskDiffDatabaseStatus
	filesError: Error | null
	protocol: TaskDiffProtocolState
	versionsStatus: TaskDiffDatabaseStatus
	versionsError: Error | null
}

// The port of `TaskDiffContext` and `useTaskDiffDatabases`: an owner that shares the resource with everything drawn in its closure.
// Provide: `TaskDiffProvider(h, { props: { resource }, view: () => children })`.
// Read: `reads: { taskDiff: TaskDiffProvider }` on a component, then `h.reads.taskDiff` (or `$.reads.taskDiff` in `update`) is the
// resource. A reader with no owner above it fails at mount, where `useTaskDiffDatabases` threw.
export const TaskDiffProvider = Html.component({
	name: 'TaskDiffProvider',
	props: Schema.Struct({ resource: opaque<TaskDiffResource>() }),
	model: Schema.Null,
	message: Schema.Never,
	shares: {
		value: ({ props }) => props.resource,
	},
}).make({
	init: () => null,
	update: ($) => $.model,
})
