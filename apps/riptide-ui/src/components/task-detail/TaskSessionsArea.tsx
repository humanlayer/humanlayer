import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { useTaskArtifactPanel } from '@/hooks/task-detail/useTaskArtifactPanel'
import type { LoadedTaskDetailPageState } from '@/hooks/task-detail/useTaskDetailPageState'

import { TaskSessionsArea as TaskSessionsAreaUi, TaskSessionsAreaEvents } from './TaskSessionsArea.ui'

type TaskArtifactPanel = ReturnType<typeof useTaskArtifactPanel>

/**
 * The sessions area of the task detail page: an empty state with a create
 * button when the task has no sessions, otherwise the session table wired to
 * the focus/edit/archive handlers.
 */
export function TaskSessionsArea({
	artifactPanel,
	taskDetail,
}: {
	artifactPanel: TaskArtifactPanel
	taskDetail: LoadedTaskDetailPageState
}) {
	const { taskId, task, data, sessionsTable } = taskDetail
	const { sessions, isOwner, canEditTask, canCreateSession } = data
	const {
		shouldIgnoreMouseEvent,
		editingSessionId,
		setEditingSessionId,
		handleActivateSession,
		handleActivateDraft,
		handleArchiveSession,
		handleCreateSession,
		handleSaveSessionTitle,
		handleOpenBypassSessionDialog,
	} = sessionsTable

	return (
		<Island
			component={TaskSessionsAreaUi}
			props={{
				taskId,
				taskOwnerUserId: task.resource_owner_user_id,
				sessions,
				isOwner,
				canEditTask,
				canCreateSession,
				isSidebarCollapsed: artifactPanel.isSidebarCollapsed,
				editingSessionId,
				shouldIgnoreMouseEvent,
			}}
			onEmit={(event) =>
				TaskSessionsAreaEvents.match(event, {
					RequestedCreateSession: () => handleCreateSession(),
					RequestedChangeEditing: ({ sessionId }) => setEditingSessionId(sessionId),
					RequestedActivateSession: ({ session }) => handleActivateSession(session),
					RequestedActivateDraft: ({ session }) => handleActivateDraft(session),
					RequestedSaveTitle: ({ sessionId, title }) => handleSaveSessionTitle(sessionId, title),
					RequestedOpenArchiveDialog: ({ session }) => handleArchiveSession(session),
					RequestedOpenBypassDialog: ({ session }) => handleOpenBypassSessionDialog(session),
				})
			}
		/>
	)
}
