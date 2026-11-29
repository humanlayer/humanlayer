import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'

import { ProviderSignInTerminalFallback } from '../ProviderSignInTerminalFallback'
import { WiredProviderSignInCard } from '../WiredProviderSignInCard'
import { WiredProviderSignInCardPairDemo } from './wired-provider-sign-in-card.pair.ui'

const meta = {
	title: 'Ports/WiredProviderSignInCard',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="w-full max-w-xl bg-background p-4">
				<Story />
			</div>
		),
	],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const HOST_ID = 'a1b2c3d4-0000-4000-8000-000000000001'
const noop = async () => {}

interface RequestFields {
	readonly status: 'requested' | 'awaiting_approval' | 'succeeded' | 'failed' | 'cancelled'
	readonly url?: string
	readonly user_code?: string
	readonly error?: string
	readonly account_label?: string
}

const requestRow = (fields: RequestFields) => ({
	id: 'req-1',
	host_id: HOST_ID,
	provider: 'claude',
	url: null,
	user_code: null,
	submitted_code: null,
	error: null,
	account_label: null,
	created_at: 1n,
	...fields,
})

const onlineHost = { host_id: HOST_ID, status: 'online', daemon_version: null, distribution: null, capabilities: null }

const collectionOf = <Row extends object>(rows: ReadonlyArray<Row>, key: (row: Row) => string) =>
	createCollection<Row, string>({
		id: `wired-provider-sign-in-${crypto.randomUUID()}`,
		getKey: key,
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

interface Scene {
	readonly online: boolean
	readonly request?: RequestFields
}

function useStaged(scene: Scene) {
	const [staged] = useState(() => ({
		sync: {
			onlineHostsCollection: collectionOf(scene.online ? [onlineHost] : [], (row) => row.host_id),
			providerLoginRequestsCollection: collectionOf(scene.request ? [requestRow(scene.request)] : [], (row) => row.id),
		},
		internal: { confirmTx: { providerLoginRequests: noop } },
	}))
	return staged
}

function ReactFrame({ scene, children }: { scene: Scene; children: ReactNode }) {
	const { sync, internal } = useStaged(scene)
	return (
		// SAFETY: a story: the card reads only the two collections staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortFrame({ scene, children }: { scene: Scene; children: ReactNode }) {
	const { sync, internal } = useStaged(scene)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the card reads only the two collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return children
}

const OFFLINE: Scene = { online: false }
const READY: Scene = { online: true }
const AWAITING_CODE: Scene = {
	online: true,
	request: { status: 'awaiting_approval', url: 'https://claude.ai/oauth/authorize?code=true' },
}
const DEVICE_CODE: Scene = {
	online: true,
	request: { status: 'awaiting_approval', url: 'https://auth.openai.com/codex/device', user_code: 'ABCD-1234' },
}
const SIGNED_IN: Scene = { online: true, request: { status: 'succeeded', account_label: 'dev@example.com' } }
const FAILED: Scene = { online: true, request: { status: 'failed', error: 'The sign-in page was closed.' } }

export const ReactOfflineCard: Story = {
	render: () => (
		<ReactFrame scene={OFFLINE}>
			<WiredProviderSignInCard hostId={HOST_ID} provider="claude" variant="card" />
		</ReactFrame>
	),
}
export const PortOfflineCard: Story = {
	render: () => (
		<PortFrame scene={OFFLINE}>
			<Island
				component={WiredProviderSignInCardPairDemo}
				props={{ hostId: HOST_ID, provider: 'claude', variant: 'card', withFallback: false }}
			/>
		</PortFrame>
	),
}

export const ReactReadyCard: Story = {
	render: () => (
		<ReactFrame scene={READY}>
			<WiredProviderSignInCard hostId={HOST_ID} provider="claude" variant="card" />
		</ReactFrame>
	),
}
export const PortReadyCard: Story = {
	render: () => (
		<PortFrame scene={READY}>
			<Island
				component={WiredProviderSignInCardPairDemo}
				props={{ hostId: HOST_ID, provider: 'claude', variant: 'card', withFallback: false }}
			/>
		</PortFrame>
	),
}

export const ReactAwaitingCodeFallback: Story = {
	render: () => (
		<ReactFrame scene={AWAITING_CODE}>
			<WiredProviderSignInCard hostId={HOST_ID} provider="claude" variant="card">
				<ProviderSignInTerminalFallback provider="claude" />
			</WiredProviderSignInCard>
		</ReactFrame>
	),
}
export const PortAwaitingCodeFallback: Story = {
	render: () => (
		<PortFrame scene={AWAITING_CODE}>
			<Island
				component={WiredProviderSignInCardPairDemo}
				props={{ hostId: HOST_ID, provider: 'claude', variant: 'card', withFallback: true }}
			/>
		</PortFrame>
	),
}

export const ReactDeviceCodeInline: Story = {
	render: () => (
		<ReactFrame scene={DEVICE_CODE}>
			<WiredProviderSignInCard hostId={HOST_ID} provider="claude" variant="inline" />
		</ReactFrame>
	),
}
export const PortDeviceCodeInline: Story = {
	render: () => (
		<PortFrame scene={DEVICE_CODE}>
			<Island
				component={WiredProviderSignInCardPairDemo}
				props={{ hostId: HOST_ID, provider: 'claude', variant: 'inline', withFallback: false }}
			/>
		</PortFrame>
	),
}

export const ReactSignedInCard: Story = {
	render: () => (
		<ReactFrame scene={SIGNED_IN}>
			<WiredProviderSignInCard hostId={HOST_ID} provider="claude" variant="card" />
		</ReactFrame>
	),
}
export const PortSignedInCard: Story = {
	render: () => (
		<PortFrame scene={SIGNED_IN}>
			<Island
				component={WiredProviderSignInCardPairDemo}
				props={{ hostId: HOST_ID, provider: 'claude', variant: 'card', withFallback: false }}
			/>
		</PortFrame>
	),
}

export const ReactFailedCard: Story = {
	render: () => (
		<ReactFrame scene={FAILED}>
			<WiredProviderSignInCard hostId={HOST_ID} provider="claude" variant="card" />
		</ReactFrame>
	),
}
export const PortFailedCard: Story = {
	render: () => (
		<PortFrame scene={FAILED}>
			<Island
				component={WiredProviderSignInCardPairDemo}
				props={{ hostId: HOST_ID, provider: 'claude', variant: 'card', withFallback: false }}
			/>
		</PortFrame>
	),
}
