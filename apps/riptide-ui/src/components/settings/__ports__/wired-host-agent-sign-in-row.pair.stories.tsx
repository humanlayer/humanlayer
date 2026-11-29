import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useAgentConnectionsStore } from '@/hooks/stores/agentConnectionsStore'

import { WiredHostAgentSignInRow } from '../agent-sign-in/WiredHostAgentSignInRow'
import { ReactWiredHostAgentSignInRow } from './ReactWiredHostAgentSignInRow.reference'

const meta = { title: 'Ports/WiredHostAgentSignInRow', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = async () => {}
const HOST_ID = 'a1b2c3d4-0000-4000-8000-000000000001'

interface Row {
	id: string
}

const request = (status: string, accountLabel: string | null) => ({
	id: `request-${status}`,
	organization_id: 'org-1',
	user_id: 'user-1',
	host_id: HOST_ID,
	provider: 'claude',
	method: 'device',
	status,
	url: null,
	user_code: null,
	submitted_code: null,
	error: null,
	account_label: accountLabel,
	expires_at: 2n,
	created_at: 1n,
	updated_at: 1n,
})

const onlineHost = {
	id: HOST_ID,
	host_id: HOST_ID,
	status: 'online',
	daemon_version: null,
	distribution: null,
	capabilities: null,
}

function collectionOf<Item extends Row>(rows: Item[]) {
	return createCollection<Item, string>({
		id: `host-agent-sign-in-row-${crypto.randomUUID()}`,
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

function useStaged(requests: Row[], hosts: Row[]) {
	const [staged] = useState(() => {
		useAgentConnectionsStore.setState({ agentConnections: [], dismissedInstallationAdvice: {} })
		return {
			sync: {
				onlineHostsCollection: collectionOf(hosts),
				sessionsCollection: collectionOf([]),
				providerLoginRequestsCollection: collectionOf(requests),
			},
			internal: { confirmTx: { providerLoginRequests: noop } },
		}
	})
	return staged
}

function ReactFrame({ requests, hosts, children }: { requests: Row[]; hosts: Row[]; children: ReactNode }) {
	const { sync, internal } = useStaged(requests, hosts)
	return (
		// SAFETY: a story: the row reads only the collections staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortFrame({ requests, hosts, children }: { requests: Row[]; hosts: Row[]; children: ReactNode }) {
	const { sync, internal } = useStaged(requests, hosts)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the row reads only the collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return children
}

const Grid = ({ children }: { children: ReactNode }) => <section className="grid gap-0.5">{children}</section>

const react = (requests: Row[], hosts: Row[], provider: 'claude' | 'codex'): Story => ({
	render: () => (
		<ReactFrame requests={requests} hosts={hosts}>
			<Grid>
				<ReactWiredHostAgentSignInRow hostId={HOST_ID} provider={provider} />
			</Grid>
		</ReactFrame>
	),
})
const port = (requests: Row[], hosts: Row[], provider: 'claude' | 'codex'): Story => ({
	render: () => (
		<PortFrame requests={requests} hosts={hosts}>
			<Grid>
				<WiredHostAgentSignInRow hostId={HOST_ID} provider={provider} />
			</Grid>
		</PortFrame>
	),
})

export const ReactSignedOut = react([], [], 'claude')
export const PortSignedOut = port([], [], 'claude')

export const ReactReady = react([], [onlineHost], 'claude')
export const PortReady = port([], [onlineHost], 'claude')

export const ReactSignedIn = react([request('succeeded', 'dev@example.com')], [onlineHost], 'claude')
export const PortSignedIn = port([request('succeeded', 'dev@example.com')], [onlineHost], 'claude')

export const ReactSignedInNoLabel = react([request('succeeded', null)], [onlineHost], 'codex')
export const PortSignedInNoLabel = port([request('succeeded', null)], [onlineHost], 'codex')

export const ReactAwaitingApproval = react([request('awaiting_approval', null)], [onlineHost], 'claude')
export const PortAwaitingApproval = port([request('awaiting_approval', null)], [onlineHost], 'claude')
