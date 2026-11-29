import { and, eq } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { taskWorkspaceSetupStateStream, taskWorkspaceViewOf } from '@/hooks/live-queries/useTaskWorkspaceView.ui'
import { resolveWorkspaceBaseDirectory } from '@/lib/workspace-launch'

// `useWorkspaceBaseDirectory(taskId, userId)` as a Stream of its value (null for single-repo / legacy tasks and while rows
// are syncing). Key the Subscription on both ids:
//   Subscription.make('workspace-base-directory', [taskId ?? null, userId ?? null], ([taskId, userId]) =>
//     workspaceBaseDirectoryStream(taskId, userId).pipe(Stream.map((baseDirectory) => Message.ChangedBaseDirectory({ baseDirectory }))))
// The Model field is `Schema.NullOr(Schema.String)`.
export const workspaceBaseDirectoryStream = (
	taskId: string | null | undefined,
	userId: string | null | undefined,
): Stream.Stream<string | null> => {
	const task = syncLiveQueryStream((q, { tasksCollection }) =>
		taskId ? q.from({ tasks: tasksCollection }).where(({ tasks }) => eq(tasks.id, taskId)) : undefined,
	).pipe(Stream.map((read) => read.data?.[0]))
	const settings = syncLiveQueryStream((q, { taskUserSettingsCollection }) =>
		taskId && userId
			? q
					.from({ settings: taskUserSettingsCollection })
					.where(({ settings }) => and(eq(settings.task_id, taskId), eq(settings.user_id, userId)))
			: undefined,
	).pipe(Stream.map((read) => read.data?.[0]))

	return Stream.zipLatest(task, settings).pipe(
		// The setup-row query restarts only when what it reads changes, not on every row update.
		Stream.changesWith(
			([taskA, settingsA], [taskB, settingsB]) =>
				taskA?.id === taskB?.id &&
				taskA?.workspace_spec === taskB?.workspace_spec &&
				taskA?.workspace_state === taskB?.workspace_state &&
				settingsA?.host_id === settingsB?.host_id &&
				settingsA?.workspace_base_directory === settingsB?.workspace_base_directory,
		),
		Stream.switchMap(([taskRow, settingsRow]) =>
			taskWorkspaceSetupStateStream(taskRow?.id ?? null, settingsRow?.host_id ?? null).pipe(
				Stream.map((setupState) =>
					resolveWorkspaceBaseDirectory(
						taskWorkspaceViewOf(
							taskRow
								? {
										...taskRow,
										workspace_spec: taskRow.workspace_spec ?? null,
										workspace_state: taskRow.workspace_state ?? null,
									}
								: null,
							setupState,
						),
						settingsRow?.workspace_base_directory ?? null,
					),
				),
			),
		),
		Stream.changes,
	)
}
