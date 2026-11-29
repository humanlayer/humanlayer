import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { type AgentConnection, useAgentConnectionsStore } from '@/hooks/stores/agentConnectionsStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { WiredThisComputerSignIn } from '../agent-sign-in/WiredThisComputerSignIn'
import { WiredThisComputerSignIn as WiredThisComputerSignInUi } from '../agent-sign-in/WiredThisComputerSignIn.ui'

// The component draws nothing outside the desktop app: say this is the desktop shell before it first reads.
Object.defineProperty(window, '__RIPTIDE_ELECTRON__', { value: {}, configurable: true })

const meta = { title: 'Ports/WiredThisComputerSignIn', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = async () => {}
const CHECKED_AT = Date.UTC(2020, 0, 1)

const READY: AgentConnection = {
	status: 'ready',
	agent: 'claude',
	path: '/Users/dev/.local/bin/claude',
	version: '2.1.240',
	installationSource: 'native',
	checkedAt: CHECKED_AT,
}
const CODEX_READY: AgentConnection = {
	status: 'ready',
	agent: 'codex',
	path: '/usr/local/bin/humanlayer',
	version: '0.200.0',
	installationSource: 'native',
	checkedAt: CHECKED_AT,
}
const CLAUDE_FAILED: AgentConnection = {
	status: 'failed',
	agent: 'claude',
	path: null,
	version: null,
	installationSource: null,
	failure: { reason: 'not_found', details: 'claude: command not found' },
	checkedAt: CHECKED_AT,
}
const CODEX_FAILED: AgentConnection = {
	status: 'failed',
	agent: 'codex',
	path: null,
	version: null,
	installationSource: null,
	failure: { reason: 'unsupported_version' },
	checkedAt: CHECKED_AT,
}

interface Variant {
	readonly connections: [AgentConnection, ...AgentConnection[]]
	readonly inAppSignIn: boolean
}

function collectionOf() {
	return createCollection<{ id: string }, string>({
		id: `wired-this-computer-sign-in-${crypto.randomUUID()}`,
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
}

// No agent is `not_checked`, so neither side starts a probe.
function useStaged(variant: Variant) {
	const [staged] = useState(() => {
		useAgentConnectionsStore.setState({ agentConnections: variant.connections, dismissedInstallationAdvice: {} })
		useSettingsStore.setState({
			claudeInAppSignInEnabled: variant.inAppSignIn,
			codexInAppSignInEnabled: variant.inAppSignIn,
		})
		return {
			sync: {
				onlineHostsCollection: collectionOf(),
				sessionsCollection: collectionOf(),
				providerLoginRequestsCollection: collectionOf(),
			},
			internal: { confirmTx: { providerLoginRequests: noop } },
		}
	})
	return staged
}

function ReactFrame({ variant, children }: { variant: Variant; children: ReactNode }) {
	const { sync, internal } = useStaged(variant)
	return (
		// SAFETY: a story: the list reads only the collections staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortFrame({ variant, children }: { variant: Variant; children: ReactNode }) {
	const { sync, internal } = useStaged(variant)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the list reads only the collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return children
}

const react = (variant: Variant): Story => ({
	render: () => (
		<ReactFrame variant={variant}>
			<WiredThisComputerSignIn />
		</ReactFrame>
	),
})
const port = (variant: Variant): Story => ({
	render: () => (
		<PortFrame variant={variant}>
			<Island component={WiredThisComputerSignInUi} props={{}} islandKey="wired-this-computer-sign-in-story" />
		</PortFrame>
	),
})

const MIXED: Variant = { connections: [READY, CODEX_FAILED], inAppSignIn: false }
const BOTH_READY: Variant = { connections: [READY, CODEX_READY], inAppSignIn: false }
const BOTH_FAILED: Variant = { connections: [CLAUDE_FAILED, CODEX_FAILED], inAppSignIn: false }
const IN_APP: Variant = { connections: [READY, CODEX_READY], inAppSignIn: true }

export const ReactMixed = react(MIXED)
export const PortMixed = port(MIXED)

export const ReactBothReady = react(BOTH_READY)
export const PortBothReady = port(BOTH_READY)

export const ReactBothFailed = react(BOTH_FAILED)
export const PortBothFailed = port(BOTH_FAILED)

export const ReactInAppSignIn = react(IN_APP)
export const PortInAppSignIn = port(IN_APP)
