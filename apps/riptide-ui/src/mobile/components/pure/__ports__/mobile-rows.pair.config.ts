import type { SessionStatus } from '@/components/session-table/types'

import type { TaskStatus } from '../MobileTaskRow'

const LABEL = { name: 'rpi:implementation', title: 'implementation' }

export const SESSION_ROWS: {
	title: string
	status?: SessionStatus
	label?: typeof LABEL
	createdAt?: string
	archived?: boolean
}[] = [
	{ title: 'Initial implementation', label: LABEL, createdAt: '2 hours ago' },
	{ title: 'Fix authentication bug', status: 'running', label: LABEL, createdAt: '5 minutes ago' },
	{
		title: 'Deploy to production',
		status: 'needs_approval',
		label: { name: 'rpi:plan', title: 'plan' },
		createdAt: '1 hour ago',
	},
	{ title: 'Session that crashed', status: 'failed', createdAt: '3 hours ago' },
	{ title: 'Session awaiting recovery', status: 'lost', label: LABEL, createdAt: '11 minutes ago' },
	{ title: 'Interrupting', status: 'interrupt_requested', createdAt: 'just now' },
	{ title: 'Launching the session', status: 'launching' },
	{
		title: 'Archived session with a rather long title that has to be cut off at the edge',
		archived: true,
		label: LABEL,
		createdAt: '2 days ago',
	},
]

export const TASK_ROWS: {
	taskName: string
	label?: typeof LABEL
	sessionCount: number
	status: TaskStatus
}[] = [
	{ taskName: 'Fix authentication bug', sessionCount: 3, status: 'idle' },
	{ taskName: 'Implementation task', label: LABEL, sessionCount: 2, status: 'running' },
	{
		taskName: 'Waiting for approval',
		label: { name: 'rpi:plan', title: 'plan' },
		sessionCount: 1,
		status: 'needs_approval',
	},
	{ taskName: 'Failed task', sessionCount: 4, status: 'failed' },
	{ taskName: 'Lost task', sessionCount: 1, status: 'lost' },
	{ taskName: 'Pending task', sessionCount: 0, status: 'pending' },
	{ taskName: 'Interrupting', label: LABEL, sessionCount: 2, status: 'interrupt_requested' },
	{
		taskName: 'Ready for the next step with a rather long name that has to be cut off at the edge',
		sessionCount: 5,
		status: 'has_next_step',
	},
]
