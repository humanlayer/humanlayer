import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { WiredHostSignInHeader } from '../agent-sign-in/WiredHostSignInHeader'
import { AgentSettingsSection } from '../AgentSettingsSection'
import { GeneralSettingsSection } from '../GeneralSettingsSection'
import { ReactAgentSettingsSection } from './ReactAgentSettingsSection.reference'
import { ReactGeneralSettingsSection } from './ReactGeneralSettingsSection.reference'
import { ReactWiredHostSignInHeader } from './ReactWiredHostSignInHeader.reference'

const meta = { title: 'Ports/AgentGeneralSettings', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = async () => {}

// Every collection the pages read is empty: the registries fall back to the bundled tables and no host is online.
const emptyCollection = () =>
	createCollection<{ id: string }, string>({
		id: `agent-general-settings-${crypto.randomUUID()}`,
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

function useStaged(settings: Partial<ReturnType<typeof useSettingsStore.getState>>) {
	const [staged] = useState(() => {
		useSettingsStore.setState({ useFoldCodingAgent: false, notificationSoundsEnabled: true, ...settings })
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

function ReactFrame({ settings, children }: { settings: Parameters<typeof useStaged>[0]; children: ReactNode }) {
	const { sync, internal } = useStaged(settings)
	return (
		// SAFETY: a story: the pages read only the empty collections staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortFrame({ settings, children }: { settings: Parameters<typeof useStaged>[0]; children: ReactNode }) {
	const { sync, internal } = useStaged(settings)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the port reads only the empty collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return children
}

export const ReactAgent: Story = {
	render: () => (
		<ReactFrame settings={{}}>
			<ReactAgentSettingsSection />
		</ReactFrame>
	),
}
export const PortAgent: Story = {
	render: () => (
		<PortFrame settings={{}}>
			<AgentSettingsSection />
		</PortFrame>
	),
}

export const ReactAgentFold: Story = {
	render: () => (
		<ReactFrame settings={{ useFoldCodingAgent: true }}>
			<ReactAgentSettingsSection />
		</ReactFrame>
	),
}
export const PortAgentFold: Story = {
	render: () => (
		<PortFrame settings={{ useFoldCodingAgent: true }}>
			<AgentSettingsSection />
		</PortFrame>
	),
}

export const ReactGeneral: Story = {
	render: () => (
		<ReactFrame settings={{}}>
			<ReactGeneralSettingsSection />
		</ReactFrame>
	),
}
export const PortGeneral: Story = {
	render: () => (
		<PortFrame settings={{}}>
			<GeneralSettingsSection />
		</PortFrame>
	),
}

export const ReactGeneralSilent: Story = {
	render: () => (
		<ReactFrame settings={{ notificationSoundsEnabled: false }}>
			<ReactGeneralSettingsSection />
		</ReactFrame>
	),
}
export const PortGeneralSilent: Story = {
	render: () => (
		<PortFrame settings={{ notificationSoundsEnabled: false }}>
			<GeneralSettingsSection />
		</PortFrame>
	),
}

export const ReactHostHeader: Story = {
	render: () => (
		<ReactFrame settings={{}}>
			<ReactWiredHostSignInHeader hostId="a1b2c3d4-0000" hostName="Mac mini" online />
		</ReactFrame>
	),
}
export const PortHostHeader: Story = {
	render: () => (
		<PortFrame settings={{}}>
			<WiredHostSignInHeader hostId="a1b2c3d4-0000" hostName="Mac mini" online />
		</PortFrame>
	),
}
