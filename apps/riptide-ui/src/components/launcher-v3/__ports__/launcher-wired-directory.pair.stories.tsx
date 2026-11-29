import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { useState } from 'react'

import { AuthBridge, SyncBridge } from '@/effect-ui/bridge-keys'

import { LauncherDirectoryControl, type LauncherDirectoryControlState } from '../controls/LauncherDirectoryControl'
import { LauncherDirectoryControlWired } from '../controls/LauncherDirectoryControlWired.ui'

const meta = {
	title: 'Ports/LauncherWiredDirectory',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="w-[560px] max-w-full p-4">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}
const USER_ID = 'user-1'
const HOST_ID = 'host-1'
const DIRECTORY = '/Users/dev/code/humanlayer'

const reactProps = {
	onOpenChange: noop,
	onChange: noop,
	onConfirm: noop,
	onBlur: noop,
	onPickDirectory: noop,
	onSelectRecent: noop,
	onSelectProject: noop,
}

const ready: LauncherDirectoryControlState = {
	status: 'ready',
	useFilesystem: false,
	recentDirectories: ['/Users/dev/code/web', '/Users/dev/code/api'],
	projects: [],
}

const sessionRows = [
	{ id: 's1', host_id: HOST_ID, created_by: USER_ID, working_directory: '/Users/dev/code/web', last_activity_at: 2 },
	{ id: 's2', host_id: HOST_ID, created_by: USER_ID, working_directory: '/Users/dev/code/api', last_activity_at: 1 },
]

function sessionsCollection() {
	return createCollection<(typeof sessionRows)[number], string>({
		id: `launcher-directory-sessions-${crypto.randomUUID()}`,
		getKey: (row) => row.id,
		startSync: true,
		sync: {
			sync: ({ begin, write, commit, markReady }) => {
				begin()
				for (const row of sessionRows) {
					write({ type: 'insert', value: row })
				}
				commit()
				markReady()
			},
		},
	})
}

function PortDirectory({ hostId, disabled }: { hostId: string | null; disabled?: boolean }) {
	const [collection] = useState(() => sessionsCollection())
	// The preview's publisher stages the real auth again whenever it changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the port reads only the user's id of the auth.
	stageBridge(AuthBridge, { user: { id: USER_ID } } as never)
	// SAFETY: a story: the port reads only the sessions collection of the sync context.
	stageBridge(SyncBridge, { sessionsCollection: collection } as never)
	return (
		<Island
			component={LauncherDirectoryControlWired}
			props={{ directory: DIRECTORY, hostId, projectId: null, disabled }}
		/>
	)
}

export const ReactList: Story = {
	render: () => (
		<LauncherDirectoryControl
			{...reactProps}
			state={ready}
			value={DIRECTORY}
			searchValue=""
			selectedProject={null}
			open={false}
		/>
	),
}
export const PortList: Story = { render: () => <PortDirectory hostId={HOST_ID} /> }

export const ReactNoHost: Story = {
	render: () => (
		<LauncherDirectoryControl
			{...reactProps}
			state={{ status: 'host-required' }}
			value={DIRECTORY}
			searchValue=""
			selectedProject={null}
			open={false}
		/>
	),
}
export const PortNoHost: Story = { render: () => <PortDirectory hostId={null} /> }

export const ReactDisabled: Story = {
	render: () => (
		<LauncherDirectoryControl
			{...reactProps}
			state={ready}
			value={DIRECTORY}
			searchValue=""
			selectedProject={null}
			open={false}
			disabled
		/>
	),
}
export const PortDisabled: Story = { render: () => <PortDirectory hostId={HOST_ID} disabled /> }
