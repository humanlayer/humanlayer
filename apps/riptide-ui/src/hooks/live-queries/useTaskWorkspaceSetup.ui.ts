import type { OnlineHost } from '@humanlayer/db/tables/online-hosts'
import { taskWorkspaceSetupForHostSelectSchema } from '@humanlayer/db/tables/task-workspace-setup-for-host'
import { eq } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

import {
	deriveTaskWorkspaceSetupView,
	type TaskWorkspaceSetupRow,
	type TaskWorkspaceSetupView,
} from './useTaskWorkspaceSetup'

// What `useTaskWorkspaceSetup(taskId, ...)` read before deriving its view: the task's parsed setup rows, the online hosts,
// and whether both live queries are ready. The Model field holds `opaque<TaskWorkspaceSetupSource>()`; start it from
// `noTaskWorkspaceSetupSource`.
export interface TaskWorkspaceSetupSource {
	readonly rows: TaskWorkspaceSetupRow[]
	readonly hosts: Pick<OnlineHost, 'host_id' | 'host_name' | 'user_id'>[]
	readonly isReady: boolean
}

export const noTaskWorkspaceSetupSource: TaskWorkspaceSetupSource = { rows: [], hosts: [], isReady: false }

// Key the Subscription on taskId (a falsy one reads as disabled, as the hook's queries did):
//   Subscription.make('workspace-setup', [taskId], ([taskId]) => taskWorkspaceSetupSourceStream(taskId).pipe(Stream.map(toMessage)))
export const taskWorkspaceSetupSourceStream = (
	taskId: string | null | undefined,
): Stream.Stream<TaskWorkspaceSetupSource> =>
	Stream.zipLatestAll(
		syncLiveQueryStream((q, { taskWorkspaceSetupForHostCollection }) =>
			taskId
				? q.from({ setup: taskWorkspaceSetupForHostCollection }).where(({ setup }) => eq(setup.task_id, taskId))
				: undefined,
		),
		syncLiveQueryStream((q, { onlineHostsCollection }) =>
			taskId ? q.from({ hosts: onlineHostsCollection }) : undefined,
		),
	).pipe(
		Stream.map(([rows, hosts]) => ({
			rows: (rows.data ?? []).flatMap((row) => {
				const result = taskWorkspaceSetupForHostSelectSchema.safeParse(row)
				return result.success ? [result.data] : []
			}),
			hosts: hosts.data ?? [],
			isReady: rows.isReady && hosts.isReady,
		})),
	)

// The hook's value, from the source: call it in `view` or `update`.
export const taskWorkspaceSetupViewOf = (
	source: TaskWorkspaceSetupSource,
	preferredHostId?: string | null,
	setupBlocksFirstSession = false,
): TaskWorkspaceSetupView =>
	deriveTaskWorkspaceSetupView({
		rows: source.rows,
		hosts: source.hosts,
		preferredHostId,
		setupBlocksFirstSession,
		isReady: source.isReady,
	})
