import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'

import { WiredSessionHostControl as WiredSessionHostControlPort } from '../WiredSessionHostControl.ui'
import { ReactWiredSessionHostControl } from './ReactWiredSessionHostControl.reference'

const meta = { title: 'Ports/WiredSessionHostControl', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const SESSION_ID = 'session-1'
const HOST_ID = 'a1b2c3d4-0000-4000-8000-000000000001'

interface Variant {
	/** The session's host, or none. */
	readonly hostId: string | null
	/** The name the online host record carries, when the host is online. */
	readonly onlineName: string | null
}

function collectionOf<Row extends { id: string }>(rows: Row[]) {
	return createCollection<Row, string>({
		id: `session-host-control-${crypto.randomUUID()}`,
		getKey: (row) => row.id,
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

// What the control reads of the sync context: the session's row and the online host records.
function useStaged({ hostId, onlineName }: Variant) {
	const [staged] = useState(() => ({
		sync: {
			sessionsCollection: collectionOf([{ id: SESSION_ID, host_id: hostId }]),
			onlineHostsCollection: collectionOf(
				onlineName === null || hostId === null
					? []
					: [{ id: hostId, host_id: hostId, host_name: onlineName, machine: null, stats: null, status: 'online' }],
			),
		},
		internal: {},
	}))
	return staged
}

// A right-aligned strip, as the breadcrumb and the sidebar header draw it, with room under it for the popover.
const Frame = ({ children }: { children: ReactNode }) => (
	<div className="h-56 w-[640px] rounded border bg-background p-3">
		<div className="flex min-w-0 max-w-[20rem] justify-end text-sm">{children}</div>
	</div>
)

function ReactControl({ variant }: { variant: Variant }) {
	const { sync, internal } = useStaged(variant)
	return (
		// SAFETY: a story: the control reads only the collections staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>
				<Frame>
					<ReactWiredSessionHostControl sessionId={SESSION_ID} className="max-w-full" />
				</Frame>
			</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortControl({ variant }: { variant: Variant }) {
	const { sync, internal } = useStaged(variant)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the port reads only the collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return (
		<Frame>
			<Island
				component={WiredSessionHostControlPort}
				props={{ sessionId: SESSION_ID, className: 'max-w-full' }}
			/>
		</Frame>
	)
}

const ONLINE: Variant = { hostId: HOST_ID, onlineName: 'dev-box' }
const OFFLINE: Variant = { hostId: HOST_ID, onlineName: null }
const NO_HOST: Variant = { hostId: null, onlineName: null }

export const ReactOnline: Story = { render: () => <ReactControl variant={ONLINE} /> }
export const PortOnline: Story = { render: () => <PortControl variant={ONLINE} /> }
export const ReactShortId: Story = { render: () => <ReactControl variant={OFFLINE} /> }
export const PortShortId: Story = { render: () => <PortControl variant={OFFLINE} /> }
export const ReactNoHost: Story = { render: () => <ReactControl variant={NO_HOST} /> }
export const PortNoHost: Story = { render: () => <PortControl variant={NO_HOST} /> }
