import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { type AgentConnection, useAgentConnectionsStore } from '@/hooks/stores/agentConnectionsStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { AgentSignInSettingsSection } from '../AgentSignInSettingsSection'
import { ReactAgentSignInSettingsSection } from './ReactAgentSignInSettingsSection.reference'

// The page draws this computer's sign-in only in the desktop app: say this is the desktop shell before it first reads.
Object.defineProperty(window, '__RIPTIDE_ELECTRON__', { value: {}, configurable: true })

const meta = { title: 'Ports/AgentSignInSettingsSection', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = async () => {}
const CHECKED_AT = Date.UTC(2020, 0, 1)

const CLAUDE_READY: AgentConnection = {
	status: 'ready',
	agent: 'claude',
	path: '/Users/dev/.local/bin/claude',
	version: '2.1.240',
	installationSource: 'native',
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
	readonly onboardingDismissedAt: number | null
}

function collectionOf() {
	return createCollection<{ id: string }, string>({
		id: `agent-sign-in-settings-${crypto.randomUUID()}`,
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
		useAgentConnectionsStore.setState({
			agentConnections: [CLAUDE_READY, CODEX_FAILED],
			dismissedInstallationAdvice: {},
		})
		useSettingsStore.setState({
			claudeInAppSignInEnabled: false,
			codexInAppSignInEnabled: false,
			onboardingDismissedAt: variant.onboardingDismissedAt,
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
		// SAFETY: a story: the page reads only the collections staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortFrame({ variant, children }: { variant: Variant; children: ReactNode }) {
	const { sync, internal } = useStaged(variant)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the page reads only the collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return children
}

const react = (variant: Variant): Story => ({
	render: () => (
		<ReactFrame variant={variant}>
			<ReactAgentSignInSettingsSection />
		</ReactFrame>
	),
})
const port = (variant: Variant): Story => ({
	render: () => (
		<PortFrame variant={variant}>
			<AgentSignInSettingsSection />
		</PortFrame>
	),
})

const SHOWN: Variant = { onboardingDismissedAt: null }
const DISMISSED: Variant = { onboardingDismissedAt: 1 }

export const ReactShown = react(SHOWN)
export const PortShown = port(SHOWN)
export const ReactDismissed = react(DISMISSED)
export const PortDismissed = port(DISMISSED)
