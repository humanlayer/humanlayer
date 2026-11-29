import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { useState } from 'react'

import { SyncBridge } from '@/effect-ui/bridge-keys'
import type { TableTask } from '@/components/task-table/TaskTable'

import { ArchivedTasksTab } from '../ArchivedTasksTab'
import { ReactArchivedTasksTab } from './ReactArchivedTasksTab.reference'

const meta = {
	title: 'Ports/ArchivedTasksTab',
	parameters: { layout: 'fullscreen' },
	decorators: [
		(Story) => (
			<div className="flex h-[420px] w-[960px] flex-col">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const TASKS: TableTask[] = [
	{
		id: 'task-1',
		name: 'Ship the billing page',
		lastActivityAt: '2026-01-02T10:00:00.000Z',
		created_at: 1767348000000,
		sessionCount: 3,
		archived: true,
	},
	{
		id: 'task-2',
		name: 'Fix the flaky sync test',
		lastActivityAt: '2026-01-01T09:30:00.000Z',
		created_at: 1767259800000,
		sessionCount: 1,
		archived: true,
		is_draft: true,
	},
]

// The rows' live indicators read the sessions: an empty collection reads as no activity.
const emptySessions = () =>
	createCollection<{ id: string }, string>({
		id: `archived-tasks-sessions-${crypto.randomUUID()}`,
		getKey: (row) => row.id,
		startSync: true,
		sync: {
			sync: ({ begin, commit, markReady }) => {
				begin()
				commit()
				markReady()
			},
		},
	})

function Staged({ children }: { children: React.ReactNode }) {
	const [sessionsCollection] = useState(emptySessions)
	// The preview's publisher stages the real sync again whenever auth changes: this renders after it and stages the story's.
	useAuth()
	// SAFETY: a story: the rows read only the sessions collection of the sync context.
	stageBridge(SyncBridge, { sessionsCollection } as never)
	return children
}

export const ReactWithTasks: Story = {
	render: () => (
		<Staged>
			<ReactArchivedTasksTab
				tasks={TASKS}
				onActivateTask={noop}
				onFocusArchivedTask={noop}
				onBlurArchivedTask={noop}
			/>
		</Staged>
	),
}
export const PortWithTasks: Story = {
	render: () => (
		<Staged>
			<ArchivedTasksTab tasks={TASKS} onActivateTask={noop} onFocusArchivedTask={noop} onBlurArchivedTask={noop} />
		</Staged>
	),
}

export const ReactEmpty: Story = {
	render: () => (
		<Staged>
			<ReactArchivedTasksTab tasks={[]} onActivateTask={noop} onFocusArchivedTask={noop} onBlurArchivedTask={noop} />
		</Staged>
	),
}
export const PortEmpty: Story = {
	render: () => (
		<Staged>
			<ArchivedTasksTab tasks={[]} onActivateTask={noop} onFocusArchivedTask={noop} onBlurArchivedTask={noop} />
		</Staged>
	),
}
