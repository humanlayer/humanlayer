import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'

import { MobileTaskDetailPage } from '../MobileTaskDetailPage'
import { MobileTasksListPage, type MobileTasksTab } from '../MobileTasksListPage'
import { SESSIONS, TASKS, type TaskDetailCaseName, type TasksListCaseName } from './mobile-pages.pair.config'
import { MobileTaskDetailPagePairDemo, MobileTasksListPagePairDemo } from './mobile-pages.pair.ui'

const meta = {
	title: 'Ports/MobilePages',
	parameters: { layout: 'fullscreen', viewport: { defaultViewport: 'mobile1' } },
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

function ReactTaskDetail({ name }: { name: TaskDetailCaseName }) {
	return (
		<MobileTaskDetailPage
			taskId="task-1"
			taskName="Fix authentication bug"
			headerDetails={
				name === 'details'
					? [
							{ label: 'Host', value: 'dex-macbook (a1b2c3)' },
							{ label: 'Directory', value: '/Users/dex/workspaces/syncopate', mono: true },
						]
					: undefined
			}
			sessions={name === 'empty' ? [] : SESSIONS}
			workspaceSetup={
				name === 'details' ? { state: 'running', stage: 'worktree', hostName: 'dex-macbook' } : undefined
			}
			onBack={noop}
			onSessionClick={noop}
			onNewSession={noop}
			artifactTrigger={
				name === 'details' ? (
					<button type="button" className="size-11 text-xs">
						Docs
					</button>
				) : undefined
			}
		/>
	)
}

export const ReactTaskDetailEmpty: Story = { render: () => <ReactTaskDetail name="empty" /> }
export const PortTaskDetailEmpty: Story = {
	render: () => <Island component={MobileTaskDetailPagePairDemo} props={{ name: 'empty' }} />,
}
export const ReactTaskDetailSessions: Story = { render: () => <ReactTaskDetail name="sessions" /> }
export const PortTaskDetailSessions: Story = {
	render: () => <Island component={MobileTaskDetailPagePairDemo} props={{ name: 'sessions' }} />,
}
export const ReactTaskDetailDetails: Story = { render: () => <ReactTaskDetail name="details" /> }
export const PortTaskDetailDetails: Story = {
	render: () => <Island component={MobileTaskDetailPagePairDemo} props={{ name: 'details' }} />,
}

function ReactTasksList({ name }: { name: TasksListCaseName }) {
	const [activeTab, setActiveTab] = useState<MobileTasksTab>(
		name === 'sharedEmpty' || name === 'shared' ? 'shared-tasks' : 'my-tasks',
	)
	return (
		<MobileTasksListPage
			myTasks={name === 'myTasksEmpty' ? [] : TASKS}
			sharedTasks={name === 'shared' ? TASKS : []}
			activeTab={activeTab}
			onTabChange={setActiveTab}
			onTaskClick={noop}
			onNewTask={noop}
		/>
	)
}

export const ReactTasksListMine: Story = { render: () => <ReactTasksList name="myTasks" /> }
export const PortTasksListMine: Story = {
	render: () => <Island component={MobileTasksListPagePairDemo} props={{ name: 'myTasks' }} />,
}
export const ReactTasksListMineEmpty: Story = { render: () => <ReactTasksList name="myTasksEmpty" /> }
export const PortTasksListMineEmpty: Story = {
	render: () => <Island component={MobileTasksListPagePairDemo} props={{ name: 'myTasksEmpty' }} />,
}
export const ReactTasksListSharedEmpty: Story = { render: () => <ReactTasksList name="sharedEmpty" /> }
export const PortTasksListSharedEmpty: Story = {
	render: () => <Island component={MobileTasksListPagePairDemo} props={{ name: 'sharedEmpty' }} />,
}
export const ReactTasksListShared: Story = { render: () => <ReactTasksList name="shared" /> }
export const PortTasksListShared: Story = {
	render: () => <Island component={MobileTasksListPagePairDemo} props={{ name: 'shared' }} />,
}
