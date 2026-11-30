import { ATTACHED_SESSIONS_ONLY } from '@humanlayer/riptide-api-contract/daemon/heartbeat'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { AuthBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useAgentConnectionsStore } from '@/hooks/stores/agentConnectionsStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { WiredOtherHostsSignIn as WiredOtherHostsSignInUi } from '../agent-sign-in/WiredOtherHostsSignIn.ui'
import { ReactWiredOtherHostsSignIn } from './ReactWiredOtherHostsSignIn.reference'

const meta = { title: 'Ports/WiredOtherHostsSignIn', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = async () => {}
const USER_ID = 'user-1'

interface Row {
	id: string
}

const host = (id: string, name: string | null, status: string, capabilities: string[] | null = null) => ({
	id,
	host_id: id,
	user_id: USER_ID,
	host_name: name,
	status,
	daemon_version: null,
	distribution: null,
	capabilities,
})

const HOSTS = [
	host('offline-host-0000-0000-000000000002', 'build-box', 'offline'),
	host('online-host-00000-0000-000000000001', 'dev-laptop', 'online'),
	host('pi-host-0000000-0000-000000000003', 'pi-zero', 'online', [ATTACHED_SESSIONS_ONLY]),
	host('nameless-host-0000-0000-000000000004', null, 'online'),
	// Another user's host: the org syncs every host, the list keeps only the signed-in user's.
	{ ...host('other-user-host-0000-0000-000000000005', 'not-mine', 'online'), user_id: 'user-2' },
]

interface Variant {
	readonly hosts: readonly Row[]
	readonly claude: boolean
	readonly codex: boolean
}

function collectionOf<Item extends Row>(rows: readonly Item[]) {
	return createCollection<Item, string>({
		id: `wired-other-hosts-sign-in-${crypto.randomUUID()}`,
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

function useStaged(variant: Variant) {
	const [staged] = useState(() => {
		useAgentConnectionsStore.setState({ agentConnections: [], dismissedInstallationAdvice: {} })
		useSettingsStore.setState({
			claudeInAppSignInEnabled: variant.claude,
			codexInAppSignInEnabled: variant.codex,
		})
		return {
			sync: {
				onlineHostsCollection: collectionOf(variant.hosts),
				sessionsCollection: collectionOf([]),
				providerLoginRequestsCollection: collectionOf([]),
			},
			internal: { confirmTx: { providerLoginRequests: noop } },
		}
	})
	return staged
}

function ReactFrame({ variant, children }: { variant: Variant; children: ReactNode }) {
	const { sync, internal } = useStaged(variant)
	const auth = useAuth()
	// The Islands inside the React list read the bridges, so the React side stages them as the port side does.
	// SAFETY: a story: the list reads only the signed-in user's id.
	stageBridge(AuthBridge, { ...auth, user: { id: USER_ID } as never })
	// SAFETY: as above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return (
		// SAFETY: a story: the list reads only the collections staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortFrame({ variant, children }: { variant: Variant; children: ReactNode }) {
	const { sync, internal } = useStaged(variant)
	const auth = useAuth()
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	// SAFETY: a story: the list reads only the signed-in user's id.
	stageBridge(AuthBridge, { ...auth, user: { id: USER_ID } as never })
	// SAFETY: as above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return children
}

const react = (variant: Variant): Story => ({
	render: () => (
		<ReactFrame variant={variant}>
			<ReactWiredOtherHostsSignIn userId={USER_ID} />
		</ReactFrame>
	),
})
const port = (variant: Variant): Story => ({
	render: () => (
		<PortFrame variant={variant}>
			<Island component={WiredOtherHostsSignInUi} props={{}} islandKey="wired-other-hosts-sign-in-story" />
		</PortFrame>
	),
})

const CLAUDE: Variant = { hosts: HOSTS, claude: true, codex: false }
const BOTH: Variant = { hosts: HOSTS, claude: true, codex: true }
const NO_PROVIDER: Variant = { hosts: HOSTS, claude: false, codex: false }
const NO_HOSTS: Variant = { hosts: [], claude: true, codex: true }

export const ReactClaude = react(CLAUDE)
export const PortClaude = port(CLAUDE)

export const ReactBoth = react(BOTH)
export const PortBoth = port(BOTH)

export const ReactNoProvider = react(NO_PROVIDER)
export const PortNoProvider = port(NO_PROVIDER)

export const ReactNoHosts = react(NO_HOSTS)
export const PortNoHosts = port(NO_HOSTS)
