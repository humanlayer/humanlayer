import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { useState } from 'react'

import { SyncBridge } from '@/effect-ui/bridge-keys'
import type { TaskStatuses } from '@/hooks/live-queries/useTaskStatuses'

import { TaskLabelCell } from '../TaskLabelCell'
import { TaskStatusIndicator } from '../TaskStatusIndicator'
import { ReactTaskLabelCell, ReactTaskStatusIndicator } from './ReactTaskStatusIndicator.reference'

const meta = {
	title: 'Ports/TaskStatusIndicator',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="flex h-16 w-64 items-center justify-center border border-border p-4">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const TASK_ID = 'task-1'
const NONE: Omit<TaskStatuses, 'isReady'> = {
	needsApprovalCount: 0,
	mostRecentSessionFailed: false,
	lostCount: 0,
	runningCount: 0,
	pendingCount: 0,
	waitingForWorkspaceCount: 0,
	interruptRequestedCount: 0,
}

interface SessionRow {
	id: string
	task_id: string
	status: string
	archived: boolean
	last_activity_at: bigint
	created_at: bigint
	labels: unknown
	next_step_suggestions: unknown
	working_directory: string | null
	permissions_mode: string | null
}

const row = (id: string, status: string, patch: Partial<SessionRow> = {}): SessionRow => ({
	id,
	task_id: TASK_ID,
	status,
	archived: false,
	last_activity_at: 1n,
	created_at: 1n,
	labels: null,
	next_step_suggestions: null,
	working_directory: null,
	permissions_mode: null,
	...patch,
})

const NEXT_STEP = [
	{
		parsedAt: 1,
		extraction: {
			type: 'next_step_found',
			nextStepPrompt: 'prompt',
			nextStepSummary: 'Proceed',
			nextStepType: 'create-plan',
			taskReference: 'eng-1-task',
		},
	},
]

const sessionsCollection = (rows: SessionRow[]) =>
	createCollection<SessionRow, string>({
		id: `task-status-sessions-${crypto.randomUUID()}`,
		getKey: (session) => session.id,
		startSync: true,
		sync: {
			sync: ({ begin, write, commit, markReady }) => {
				begin()
				for (const session of rows) {
					write({ type: 'insert', value: session })
				}
				commit()
				markReady()
			},
		},
	})

function PortStatusIndicator({ rows }: { rows: SessionRow[] }) {
	const [collection] = useState(() => sessionsCollection(rows))
	// The preview's publisher stages the real sync again whenever auth changes: this renders after it and stages the story's.
	useAuth()
	// SAFETY: a story: the port reads only the sessions collection of the sync context.
	stageBridge(SyncBridge, { sessionsCollection: collection } as never)
	return <TaskStatusIndicator taskId={TASK_ID} />
}

function PortLabelCell({ rows }: { rows: SessionRow[] }) {
	const [collection] = useState(() => sessionsCollection(rows))
	useAuth()
	// SAFETY: a story: the port reads only the sessions collection of the sync context.
	stageBridge(SyncBridge, { sessionsCollection: collection } as never)
	return <TaskLabelCell taskId={TASK_ID} />
}

const react = (statuses: Partial<Omit<TaskStatuses, 'isReady'>>, hasNextStep = false): Story => ({
	render: () => <ReactTaskStatusIndicator statuses={{ ...NONE, ...statuses }} hasNextStep={hasNextStep} />,
})
const port = (rows: SessionRow[]): Story => ({ render: () => <PortStatusIndicator rows={rows} /> })

export const ReactNeedsApproval = react({ needsApprovalCount: 2 })
export const PortNeedsApproval = port([row('a', 'needs_approval'), row('b', 'needs_approval')])
export const ReactFailed = react({ mostRecentSessionFailed: true })
export const PortFailed = port([row('a', 'failed')])
export const ReactLost = react({ lostCount: 1 })
export const PortLost = port([row('a', 'lost')])
export const ReactRunning = react({ runningCount: 2 })
export const PortRunning = port([row('a', 'running'), row('b', 'running')])
export const ReactWaiting = react({ waitingForWorkspaceCount: 1 })
export const PortWaiting = port([row('a', 'waiting_for_workspace')])
export const ReactPending = react({ pendingCount: 1 })
export const PortPending = port([row('a', 'launching')])
export const ReactInterrupt = react({ interruptRequestedCount: 1 })
export const PortInterrupt = port([row('a', 'interrupt_requested')])
export const ReactNextStep = react({}, true)
export const PortNextStep = port([row('a', 'done', { next_step_suggestions: NEXT_STEP })])
export const ReactIdle = react({})
export const PortIdle = port([row('a', 'done')])

const LABEL = { name: 'rpi:research', title: 'Research' }
export const ReactLabel: Story = { render: () => <ReactTaskLabelCell label={LABEL} /> }
export const PortLabel: Story = { render: () => <PortLabelCell rows={[row('a', 'done', { labels: [LABEL] })]} /> }
export const ReactNoLabel: Story = { render: () => <ReactTaskLabelCell label={null} /> }
export const PortNoLabel: Story = { render: () => <PortLabelCell rows={[row('a', 'done')]} /> }
