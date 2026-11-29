import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { useState } from 'react'

import { AuthBridge, SyncBridge } from '@/effect-ui/bridge-keys'
import { describeHostState, hostAcceptsLaunch, type HostState } from '@/lib/host-state'

import { LauncherHostStateNotice } from '../controls/LauncherHostStateNotice'
import { LauncherHostStateNoticeWired } from '../controls/LauncherHostStateNoticeWired.ui'

const meta = {
	title: 'Ports/LauncherWiredHostState',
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

const USER_ID = 'user-1'
const HOST_ID = 'host-1'

const offlineRow = {
	host_id: HOST_ID,
	user_id: USER_ID,
	host_name: 'work-laptop',
	status: 'offline',
	last_seen: BigInt(0),
	update_state: null,
}

function hostCollection(rows: (typeof offlineRow)[]) {
	return createCollection<(typeof offlineRow)[number], string>({
		id: `launcher-host-state-${crypto.randomUUID()}`,
		getKey: (row) => row.host_id,
		startSync: true,
		sync: {
			sync: ({ begin, write, commit, markReady }) => {
				begin()
				for (const row of rows) {
					write({ type: 'insert', value: row })
				}
				commit()
				markReady()
			},
		},
	})
}

// What the React control draws for the state the selected host is in.
function ReactHostState({ state, registered }: { state: HostState; registered: boolean }) {
	const { notice } = describeHostState({
		state,
		hostLabel: 'work-laptop',
		isLocal: false,
		acceptsLaunch: hostAcceptsLaunch({ state, registered }),
	})
	return notice ? <LauncherHostStateNotice state={state} message={notice} /> : null
}

function PortHostState({ registered }: { registered: boolean }) {
	const [collection] = useState(() => hostCollection(registered ? [offlineRow] : []))
	// The preview's publisher stages the real auth again whenever it changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the port reads only the user's id of the auth.
	stageBridge(AuthBridge, { user: { id: USER_ID } } as never)
	// SAFETY: a story: the port reads only the online hosts collection of the sync context.
	stageBridge(SyncBridge, { onlineHostsCollection: collection } as never)
	return <Island component={LauncherHostStateNoticeWired} props={{ hostId: HOST_ID }} />
}

export const ReactOffline: Story = { render: () => <ReactHostState state="offline" registered /> }
export const PortOffline: Story = { render: () => <PortHostState registered /> }
export const ReactRemoved: Story = { render: () => <ReactHostState state="removed" registered={false} /> }
export const PortRemoved: Story = { render: () => <PortHostState registered={false} /> }
