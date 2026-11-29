import { deriveWorkspaceView, type WorkspaceView } from '@humanlayer/db/utils/workspace-view'
import type { WorkspaceSpec, WorkspaceState } from '@humanlayer/schemas/effect/workspace'
import { and, eq } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

interface WorkspaceTaskInput {
	readonly id: string
	readonly workspace_spec: WorkspaceSpec | null
	readonly workspace_state: WorkspaceState | null
}

const setupRowsStream = (taskId: string | null, hostId: string | null) =>
	syncLiveQueryStream((q, { taskWorkspaceSetupForHostCollection }) => {
		if (!taskId || !hostId) {
			return undefined
		}
		return q
			.from({ setup: taskWorkspaceSetupForHostCollection })
			.where(({ setup }) => and(eq(setup.task_id, taskId), eq(setup.host_id, hostId)))
	})

export type TaskWorkspaceSetupState = NonNullable<
	Stream.Success<ReturnType<typeof setupRowsStream>>['data']
>[number]['workspace_setup_state']

// `useTaskWorkspaceView(task, hostId)`'s live query as a Stream of the selected host's `workspace_setup_state` (undefined
// until a row exists). The Model field holds `opaque<TaskWorkspaceSetupState | undefined>()`. Key the Subscription on the task id and host id:
//   Subscription.make('workspace-setup-state', [task?.id ?? null, hostId ?? null], ([taskId, hostId]) => taskWorkspaceSetupStateStream(taskId, hostId).pipe(Stream.map(toMessage)))
export const taskWorkspaceSetupStateStream = (
	taskId: string | null,
	hostId: string | null,
): Stream.Stream<TaskWorkspaceSetupState | undefined> =>
	setupRowsStream(taskId, hostId).pipe(Stream.map((read) => read.data?.[0]?.workspace_setup_state))

// The hook's value: call it in `view` or `update` with the task and the Model's setup state.
export const taskWorkspaceViewOf = (
	task: WorkspaceTaskInput | null | undefined,
	workspaceSetupState: TaskWorkspaceSetupState | undefined,
): WorkspaceView | null =>
	deriveWorkspaceView({
		workspaceSpec: task ? task.workspace_spec : null,
		workspaceSetupState,
		legacyWorkspaceState: task ? task.workspace_state : null,
	})
