import type { MobileTaskDetailSession } from '../MobileTaskDetailPage'
import type { MobileTasksListTask } from '../MobileTasksListPage'

export const SESSIONS: MobileTaskDetailSession[] = [
	{
		sessionId: 'session-1',
		title: 'Initial investigation',
		status: 'running',
		label: { name: 'rpi:implementation', title: 'implementation' },
		createdAt: '2 minutes ago',
	},
	{ sessionId: 'session-2', title: 'Fix JWT token expiry', status: 'needs_approval', createdAt: '1 hour ago' },
	{
		sessionId: 'session-3',
		title: 'Spike: legacy token migration',
		label: { name: 'rpi:research', title: 'research' },
		createdAt: '2 weeks ago',
		archived: true,
	},
]

export const TASKS: MobileTasksListTask[] = [
	{
		taskId: 'task-1',
		taskName: 'Fix authentication bug',
		label: { name: 'rpi:implementation', title: 'implementation' },
		sessionCount: 3,
		status: 'running',
	},
	{ taskId: 'task-2', taskName: 'Add refresh token rotation', sessionCount: 1, status: 'needs_approval' },
	{ taskId: 'task-3', taskName: 'Write the migration plan', sessionCount: 0, status: 'pending' },
]

export type TaskDetailCaseName = 'empty' | 'sessions' | 'details'

export type TasksListCaseName = 'myTasks' | 'myTasksEmpty' | 'sharedEmpty' | 'shared'
