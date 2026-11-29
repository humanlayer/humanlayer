import { Effect } from 'effect'

import { navigate } from '@/effect-ui/router.ui'
import { useTerminalStore } from '@/hooks/stores/terminalStore'
import type { useSessionActions } from '@/hooks/useSessionActions'
import { cleanupPtyForSession } from '@/integrations/desktop/pty'
import { showUndoToast } from '@/utils/undoToast'

import type { SessionDetailSession } from './useSessionDetailData'

// `useSessionArchiveAndTask(...)` as one Command body. `isTaskAssignmentOpen` was a `useState`: keep it in the Model
// (initially `false`) and flip it with a message. `handleToggleArchive` is `toggleSessionArchiveEffect`: run it from the
// message the archive control and the page hotkey send.
export const toggleSessionArchiveEffect = (input: {
	readonly session: SessionDetailSession | undefined
	readonly archiveSession: ReturnType<typeof useSessionActions>['archiveSession']
}): Effect.Effect<void> =>
	Effect.suspend(() => {
		const { session, archiveSession } = input
		if (!session) {
			return Effect.void
		}
		const isCurrentlyArchived = session.archived ?? false
		const newArchivedState = !isCurrentlyArchived
		const sessionTitle = session.title || session.summary || 'Untitled Session'

		archiveSession({ sessionId: session.id, archived: newArchivedState })

		// Clear terminal state on archive; skip for task-bound sessions, the task owns the terminal and it should survive session archival
		if (newArchivedState && !session.task_id) {
			cleanupPtyForSession(session.id)
			useTerminalStore.getState().clearTerminalState(session.id)
		}

		showUndoToast({
			type: newArchivedState ? 'archive_session' : 'unarchive_session',
			entityId: session.id,
			title: newArchivedState ? 'Session Archived' : 'Session Un-archived',
			description: sessionTitle,
			onUndo: () => {
				archiveSession({ sessionId: session.id, archived: !newArchivedState })
			},
		})

		if (!newArchivedState) {
			return Effect.void
		}
		return session.task_id
			? navigate({ to: '/tasks/$taskId', params: { taskId: session.task_id } })
			: navigate({ to: '/sessions', search: { tab: 'sessions' } })
	})
