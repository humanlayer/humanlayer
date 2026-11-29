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

import { SignInHost } from '../agent-sign-in/SignInHost'
import { WiredLocalAgentRow as WiredLocalAgentRowUi } from '../agent-sign-in/WiredLocalAgentRow.ui'
import { ReactWiredLocalAgentRow } from './ReactWiredLocalAgentRow.reference'

const meta = { title: 'Ports/WiredLocalAgentRow', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = async () => {}
const HOST_ID = 'a1b2c3d4-0000-4000-8000-000000000001'

const READY: AgentConnection = {
	status: 'ready',
	agent: 'claude',
	path: '/usr/local/bin/claude',
	version: '2.1.0',
	installationSource: 'npm',
	checkedAt: 0,
}
const UNCHECKED: AgentConnection = {
	status: 'not_checked',
	agent: 'claude',
	path: null,
	version: null,
	installationSource: null,
	checkedAt: null,
}
const NOT_FOUND: AgentConnection = {
	status: 'failed',
	agent: 'claude',
	path: null,
	version: null,
	installationSource: null,
	checkedAt: 0,
	failure: { reason: 'not_found', details: 'claude: command not found' },
}
const AUTH_REQUIRED: AgentConnection = {
	status: 'failed',
	agent: 'claude',
	path: '/usr/local/bin/claude',
	version: '2.1.0',
	installationSource: 'native',
	checkedAt: 0,
	failure: { reason: 'authentication_required', details: 'Not logged in' },
}

interface Variant {
	readonly connection: AgentConnection
	readonly isChecking: boolean
	readonly probeError: string | null
	readonly inAppSignIn: boolean
}

// Every collection the sign-in cells read is empty: the host is offline and nothing was signed in.
const emptyCollection = () =>
	createCollection<{ id: string }, string>({
		id: `wired-local-agent-row-${crypto.randomUUID()}`,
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

function useStaged(variant: Variant) {
	const [staged] = useState(() => {
		useAgentConnectionsStore.setState({ agentConnections: [variant.connection], dismissedInstallationAdvice: {} })
		useSettingsStore.setState({ claudeInAppSignInEnabled: variant.inAppSignIn })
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

function ReactFrame({ variant, children }: { variant: Variant; children: ReactNode }) {
	const { sync, internal } = useStaged(variant)
	return (
		// SAFETY: a story: the row reads only the empty collections staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortFrame({ variant, children }: { variant: Variant; children: ReactNode }) {
	const { sync, internal } = useStaged(variant)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the row reads only the empty collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return children
}

const react = (variant: Variant): Story => ({
	render: () => (
		<ReactFrame variant={variant}>
			<SignInHost>
				<ReactWiredLocalAgentRow
					agent="claude"
					localHostId={HOST_ID}
					connection={variant.connection}
					isChecking={variant.isChecking}
					probeError={variant.probeError}
					onCheck={() => {}}
				/>
			</SignInHost>
		</ReactFrame>
	),
})

const port = (variant: Variant): Story => ({
	render: () => (
		<PortFrame variant={variant}>
			<SignInHost>
				<Island
					component={WiredLocalAgentRowUi}
					props={{
						agent: 'claude',
						localHostId: HOST_ID,
						connection: variant.connection,
						isChecking: variant.isChecking,
						probeError: variant.probeError,
					}}
					islandKey="wired-local-agent-row-story"
				/>
			</SignInHost>
		</PortFrame>
	),
})

const NOT_CHECKED: Variant = { connection: UNCHECKED, isChecking: false, probeError: null, inAppSignIn: false }
const CHECKING: Variant = { connection: UNCHECKED, isChecking: true, probeError: null, inAppSignIn: false }
const FAILED: Variant = { connection: NOT_FOUND, isChecking: false, probeError: null, inAppSignIn: false }
const READY_ROW: Variant = { connection: READY, isChecking: false, probeError: null, inAppSignIn: false }
const AUTH_FAILED: Variant = { connection: AUTH_REQUIRED, isChecking: false, probeError: null, inAppSignIn: false }
const SIGN_IN: Variant = { connection: READY, isChecking: false, probeError: null, inAppSignIn: true }

export const ReactNotChecked = react(NOT_CHECKED)
export const PortNotChecked = port(NOT_CHECKED)

export const ReactChecking = react(CHECKING)
export const PortChecking = port(CHECKING)

export const ReactFailedNotFound = react(FAILED)
export const PortFailedNotFound = port(FAILED)

export const ReactReady = react(READY_ROW)
export const PortReady = port(READY_ROW)

export const ReactAuthRequired = react(AUTH_FAILED)
export const PortAuthRequired = port(AUTH_FAILED)

export const ReactSignInCells = react(SIGN_IN)
export const PortSignInCells = port(SIGN_IN)
