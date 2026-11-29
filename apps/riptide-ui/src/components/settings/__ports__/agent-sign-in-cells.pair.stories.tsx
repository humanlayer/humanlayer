import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { type AgentConnection, useAgentConnectionsStore } from '@/hooks/stores/agentConnectionsStore'

import { SignInAgentRow, SignInRowStatus } from '../agent-sign-in/SignInHost'
import { WiredLocalAgentStatus } from '../agent-sign-in/WiredLocalAgentStatus'
import { WiredProviderSignInCells } from '../agent-sign-in/WiredProviderSignInCells'
import { ReactWiredLocalAgentStatus } from './ReactWiredLocalAgentStatus.reference'
import { ReactWiredProviderSignInCells } from './ReactWiredProviderSignInCells.reference'

const meta = { title: 'Ports/AgentSignInCells', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = async () => {}

const READY: AgentConnection = {
	status: 'ready',
	agent: 'claude',
	path: '/usr/local/bin/claude',
	version: '2.1.0',
	installationSource: 'npm',
	checkedAt: 0,
}
const NATIVE: AgentConnection = { ...READY, installationSource: 'native' }
const UNCHECKED: AgentConnection = {
	status: 'not_checked',
	agent: 'claude',
	path: null,
	version: null,
	installationSource: null,
	checkedAt: null,
}

// Every collection the cells read is empty: the host is offline and nothing was signed in.
const emptyCollection = () =>
	createCollection<{ id: string }, string>({
		id: `agent-sign-in-cells-${crypto.randomUUID()}`,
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

function useStaged(connections: readonly AgentConnection[]) {
	const [staged] = useState(() => {
		useAgentConnectionsStore.setState({
			agentConnections: [connections[0] ?? UNCHECKED, ...connections.slice(1)],
			dismissedInstallationAdvice: {},
		})
		const collection = emptyCollection()
		return {
			sync: {
				onlineHostsCollection: collection,
				sessionsCollection: collection,
				providerLoginRequestsCollection: collection,
			},
			internal: { confirmTx: { providerLoginRequests: noop } },
		}
	})
	return staged
}

function ReactFrame({ connections, children }: { connections: readonly AgentConnection[]; children: ReactNode }) {
	const { sync, internal } = useStaged(connections)
	return (
		// SAFETY: a story: the cells read only the empty collections staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortFrame({ connections, children }: { connections: readonly AgentConnection[]; children: ReactNode }) {
	const { sync, internal } = useStaged(connections)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the cells read only the empty collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return children
}

const HOST_ID = 'a1b2c3d4-0000-4000-8000-000000000001'

export const ReactStatusReady: Story = {
	render: () => (
		<ReactFrame connections={[READY]}>
			<SignInAgentRow name="Claude Code">
				<ReactWiredLocalAgentStatus agent="claude" connection={READY} isChecking={false} probeError={null} />
			</SignInAgentRow>
		</ReactFrame>
	),
}
export const PortStatusReady: Story = {
	render: () => (
		<PortFrame connections={[READY]}>
			<SignInAgentRow name="Claude Code">
				<WiredLocalAgentStatus agent="claude" connection={READY} isChecking={false} probeError={null} />
			</SignInAgentRow>
		</PortFrame>
	),
}

export const ReactStatusNative: Story = {
	render: () => (
		<ReactFrame connections={[NATIVE]}>
			<SignInAgentRow name="Claude Code">
				<ReactWiredLocalAgentStatus agent="claude" connection={NATIVE} isChecking={false} probeError="Timed out" />
			</SignInAgentRow>
		</ReactFrame>
	),
}
export const PortStatusNative: Story = {
	render: () => (
		<PortFrame connections={[NATIVE]}>
			<SignInAgentRow name="Claude Code">
				<WiredLocalAgentStatus agent="claude" connection={NATIVE} isChecking={false} probeError="Timed out" />
			</SignInAgentRow>
		</PortFrame>
	),
}

export const ReactStatusNotChecked: Story = {
	render: () => (
		<ReactFrame connections={[UNCHECKED]}>
			<SignInAgentRow name="Claude Code">
				<ReactWiredLocalAgentStatus agent="claude" connection={undefined} isChecking={false} probeError={null} />
			</SignInAgentRow>
		</ReactFrame>
	),
}
export const PortStatusNotChecked: Story = {
	render: () => (
		<PortFrame connections={[UNCHECKED]}>
			<SignInAgentRow name="Claude Code">
				<WiredLocalAgentStatus agent="claude" connection={undefined} isChecking={false} probeError={null} />
			</SignInAgentRow>
		</PortFrame>
	),
}

export const ReactStatusChecking: Story = {
	render: () => (
		<ReactFrame connections={[UNCHECKED]}>
			<SignInAgentRow name="Codex">
				<ReactWiredLocalAgentStatus agent="codex" connection={UNCHECKED} isChecking probeError="Could not reach it" />
			</SignInAgentRow>
		</ReactFrame>
	),
}
export const PortStatusChecking: Story = {
	render: () => (
		<PortFrame connections={[UNCHECKED]}>
			<SignInAgentRow name="Codex">
				<WiredLocalAgentStatus agent="codex" connection={UNCHECKED} isChecking probeError="Could not reach it" />
			</SignInAgentRow>
		</PortFrame>
	),
}

export const ReactCellsSignedOut: Story = {
	render: () => (
		<ReactFrame connections={[UNCHECKED]}>
			<SignInAgentRow name="Claude Code">
				<SignInRowStatus label="No sign-in from HumanLayer" tone="idle" />
				<ReactWiredProviderSignInCells hostId={HOST_ID} provider="claude" />
			</SignInAgentRow>
		</ReactFrame>
	),
}
export const PortCellsSignedOut: Story = {
	render: () => (
		<PortFrame connections={[UNCHECKED]}>
			<SignInAgentRow name="Claude Code">
				<SignInRowStatus label="No sign-in from HumanLayer" tone="idle" />
				<WiredProviderSignInCells hostId={HOST_ID} provider="claude" />
			</SignInAgentRow>
		</PortFrame>
	),
}

export const ReactCellsColocatedReady: Story = {
	render: () => (
		<ReactFrame connections={[READY]}>
			<SignInAgentRow name="Claude Code">
				<SignInRowStatus label="Ready" tone="ready" />
				<ReactWiredProviderSignInCells hostId={HOST_ID} provider="claude" isColocated />
			</SignInAgentRow>
		</ReactFrame>
	),
}
export const PortCellsColocatedReady: Story = {
	render: () => (
		<PortFrame connections={[READY]}>
			<SignInAgentRow name="Claude Code">
				<SignInRowStatus label="Ready" tone="ready" />
				<WiredProviderSignInCells hostId={HOST_ID} provider="claude" isColocated />
			</SignInAgentRow>
		</PortFrame>
	),
}
