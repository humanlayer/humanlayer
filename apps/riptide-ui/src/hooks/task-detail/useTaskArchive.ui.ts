import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect } from 'effect'

import type { TableSession } from '@/components/session-table/types'
import { ApiBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { navigate } from '@/effect-ui/router.ui'
import { useTaskDiffReviewMarksStore } from '@/hooks/stores/taskDiffReviewMarksStore'
import { useTerminalStore } from '@/hooks/stores/terminalStore'
import type { TaskDetailTask } from '@/hooks/task-detail/useTaskDetailData.ui'
import { buildTaskActions } from '@/hooks/useTaskActions'
import { cleanupPtyForSession } from '@/integrations/desktop/pty'
import { showUndoToast } from '@/utils/undoToast'

// `useTaskArchive({ task, sessions })`'s `handleArchiveTask` as a Command body: `archiveTask({ task, sessions })`.
// It archives or un-archives the task and its sessions, cleans up their terminal state, shows the undo toast and navigates
// back to the sessions list after archiving. It does nothing without a task.
export const archiveTask = (input: {
	readonly task: TaskDetailTask | undefined
	readonly sessions: readonly TableSession[]
}): Effect.Effect<void> =>
	Effect.suspend(() => {
		const { task, sessions } = input
		if (!task) {
			return Effect.void
		}
		const sync = readBridge(SyncBridge)
		const syncInternal = readBridge(SyncInternalBridge)
		if (sync === null || syncInternal === null) {
			return Effect.die(new Error('useTaskActions must be used within a SyncProvider'))
		}
		const taskActions = buildTaskActions(sync, syncInternal, readBridge(ApiBridge).client)
		const newArchivedState = !(task.archived ?? false)

		const sessionIds = sessions.map((s) => s.id)
		const sessionCount = sessionIds.length

		return Effect.sync(() => {
			taskActions.archiveTask({
				taskId: task.id,
				archived: newArchivedState,
				cascadeToSessions: true,
				sessionIds,
			})

			if (newArchivedState) {
				useTerminalStore.getState().clearTerminalState(`task-${task.id}`)
				useTaskDiffReviewMarksStore.getState().clearTask(task.id)
				cleanupPtyForSession(`task-${task.id}`)
				for (const sid of sessionIds) {
					cleanupPtyForSession(sid)
					useTerminalStore.getState().clearTerminalState(sid)
				}
			}

			const sessionSuffix = sessionCount > 0 ? ` + ${sessionCount} session${sessionCount !== 1 ? 's' : ''}` : ''

			showUndoToast({
				type: newArchivedState ? 'archive_task' : 'unarchive_task',
				entityId: task.id,
				title: newArchivedState ? 'Task Archived' : 'Task Un-archived',
				description: `${task.name}${sessionSuffix}`,
				onUndo: () => {
					taskActions.archiveTask({
						taskId: task.id,
						archived: !newArchivedState,
						cascadeToSessions: true,
						sessionIds,
					})
				},
			})
		}).pipe(Effect.andThen(newArchivedState ? navigate({ to: '/sessions' }) : Effect.void))
	})
