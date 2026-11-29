import { Table, TableBody, TableHead, TableHeader, TableRow } from '@humanlayer/ui/components/table'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'

import { useFocusStore } from '@/hooks/stores/focusStore'

import { getSessionStatusClass, getSessionStatusDisplay, type TableSession } from '../types'
import { type SessionFocusCursor, WiredSessionTableRow } from '../WiredSessionTableRow'
import { WiredSessionTableRowPairDemo } from './wired-session-table-row.pair.ui'

const sessions: TableSession[] = [
	{
		id: '1',
		title: 'Implement authentication flow',
		status: 'running',
		workingDirectory: '/Users/dev/projects/myapp/src/features/auth',
		lastActivityAt: '2024-01-01T00:00:00.000Z',
		taskId: 'task-1',
		taskName: 'Authentication rework',
		labels: [{ name: 'feature', title: 'Feature' }],
	},
	{
		id: '2',
		title: 'Fix the flaky upload test',
		status: 'ready_for_input',
		workingDirectory: '/Users/dev/projects/myapp/src/uploads',
		lastActivityAt: '2024-01-01T00:00:00.000Z',
		taskId: 'task-2',
		taskName: 'Test stability',
		labels: [{ name: 'bug', title: 'Bug' }],
	},
]

const meta = {
	title: 'Ports/WiredSessionTableRow',
	parameters: { layout: 'padded' },
	// The focus cursor lives in a store the row subscribes to: set it before each story renders.
	beforeEach: () => {
		useFocusStore.setState({ focusedSessionId: null, focusedArchivedSessionId: null })
	},
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const reactRows = (focusCursor: SessionFocusCursor) => (
	<Table>
		<TableHeader>
			<TableRow>
				<TableHead className="pl-16">Status</TableHead>
				<TableHead>Title</TableHead>
				<TableHead>Labels</TableHead>
				<TableHead>Task</TableHead>
				<TableHead>Working Directory</TableHead>
				<TableHead>Updated</TableHead>
				<TableHead className="w-[40px]" />
			</TableRow>
		</TableHeader>
		<TableBody>
			{sessions.map((session) => (
				<WiredSessionTableRow
					key={session.id}
					session={session}
					focusCursor={focusCursor}
					isDraftsView={false}
					hideTaskColumn={false}
					showCreatedBy={false}
					compactMode={false}
					hideActionMenu={false}
					isShareLinkHidden={false}
					isArchiveActionHidden={false}
					isBypassActionHidden={false}
					isEditing={false}
					editValue=""
					onEditChange={fn()}
					onEditSave={fn()}
					onEditCancel={fn()}
					onStartEdit={fn()}
					onRowClick={fn()}
					onRowMouseEnter={fn()}
					onRowMouseLeave={fn()}
					onOpenArchiveDialog={fn()}
					onOpenBypassDialog={fn()}
					renderSessionStatus={(row) => (
						<span className={getSessionStatusClass(row.status)}>{getSessionStatusDisplay(row.status)}</span>
					)}
				/>
			))}
		</TableBody>
	</Table>
)

const portRows = (focusCursor: SessionFocusCursor) => (
	<Island component={WiredSessionTableRowPairDemo} props={{ sessions, focusCursor }} />
)

export const ReactNoneFocused: Story = { render: () => reactRows('session') }
export const PortNoneFocused: Story = { render: () => portRows('session') }

export const ReactSessionFocused: Story = {
	beforeEach: () => {
		useFocusStore.setState({ focusedSessionId: '2' })
	},
	render: () => reactRows('session'),
}
export const PortSessionFocused: Story = {
	beforeEach: () => {
		useFocusStore.setState({ focusedSessionId: '2' })
	},
	render: () => portRows('session'),
}

// The archived cursor reads another field of the store: the session cursor must not light the row.
export const ReactArchivedCursor: Story = {
	beforeEach: () => {
		useFocusStore.setState({ focusedSessionId: '1', focusedArchivedSessionId: '2' })
	},
	render: () => reactRows('archived-session'),
}
export const PortArchivedCursor: Story = {
	beforeEach: () => {
		useFocusStore.setState({ focusedSessionId: '1', focusedArchivedSessionId: '2' })
	},
	render: () => portRows('archived-session'),
}
