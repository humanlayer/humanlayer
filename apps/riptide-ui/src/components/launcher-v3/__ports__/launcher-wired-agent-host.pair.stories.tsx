import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'
import { useForm } from 'react-hook-form'

import { SyncContext } from '@/components/providers/SyncContext'
import { AuthBridge, SyncBridge } from '@/effect-ui/bridge-keys'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { getLaunchConfigurationForCodingAgent } from '@/lib/auto-advance'

import { LauncherHostControl } from '../controls/LauncherHostControl'
import { LauncherAgentControlWired } from '../controls/LauncherAgentControlWired'
import { LauncherAgentControlWired as LauncherAgentControlWiredPort } from '../controls/LauncherAgentControlWired.ui'
import { LauncherHostControlWired } from '../controls/LauncherHostControlWired'
import { LauncherHostControlWired as LauncherHostControlWiredPort } from '../controls/LauncherHostControlWired.ui'

const meta = {
	title: 'Ports/LauncherWiredAgentHost',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="h-[420px] w-[560px] max-w-full p-4">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}
const USER_ID = 'user-1'
const HOST_ID = 'host-1'

// Every collection the controls read is empty: the registries fall back to the bundled tables and no host is online.
const collectionOf = <Row extends { readonly id: string }>(rows: readonly Row[]) =>
	createCollection<Row, string>({
		id: `launcher-agent-host-${crypto.randomUUID()}`,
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

function useEmptySync() {
	const [sync] = useState(() => {
		const collection = collectionOf<{ id: string }>([])
		return { onlineHostsCollection: collection, sessionsCollection: collection }
	})
	return sync
}

function ReactFrame({ children }: { children: ReactNode }) {
	const sync = useEmptySync()
	// SAFETY: a story: the controls read only the empty collections staged above.
	return <SyncContext.Provider value={sync as never}>{children}</SyncContext.Provider>
}

function PortFrame({ children }: { children: ReactNode }) {
	const sync = useEmptySync()
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the port reads only the empty collections staged above.
	stageBridge(SyncBridge, sync as never)
	return <>{children}</>
}

type CodingAgent = 'claude' | 'codelayer'

// The form the launcher builds from the settings' defaults.
function agentValues(agent: CodingAgent) {
	const launch = getLaunchConfigurationForCodingAgent({ codingAgent: agent, ...useSettingsStore.getState() })
	return {
		agent,
		provider: launch.provider,
		model: launch.model,
		effort: 'high',
		fastMode: false,
		permissionsMode: 'default',
		hostId: null,
	} as const
}

function ReactAgent({ agent, disabled }: { agent: CodingAgent; disabled?: boolean }) {
	// SAFETY: a story: only the fields this control reads are given.
	const form = useForm({ defaultValues: agentValues(agent) as never })
	return (
		<ReactFrame>
			<LauncherAgentControlWired control={form.control as never} disabled={disabled} />
		</ReactFrame>
	)
}

// The form's values stay where the story keeps them, as the React wiring's `useController` did.
function PortAgent({ agent, disabled }: { agent: CodingAgent; disabled?: boolean }) {
	const [values, setValues] = useState(() => agentValues(agent))
	return (
		<PortFrame>
			<Island
				component={LauncherAgentControlWiredPort}
				props={{ ...values, disabled }}
				onEmit={(event) => {
					if (event._tag === 'ChangedAgent') setValues((current) => ({ ...current, agent: event.agent }))
					if (event._tag === 'ChangedModel') setValues((current) => ({ ...current, model: event.model }))
					if (event._tag === 'ChangedEffort') setValues((current) => ({ ...current, effort: event.effort ?? '' }))
					if (event._tag === 'ChangedFastMode') setValues((current) => ({ ...current, fastMode: event.enabled }))
				}}
				islandKey="story-agent-control"
			/>
		</PortFrame>
	)
}

function ReactHostEmpty() {
	// SAFETY: a story: only the fields this control reads are given.
	const form = useForm({ defaultValues: { hostId: null, agent: 'claude', provider: 'anthropic' } as never })
	return (
		<ReactFrame>
			<LauncherHostControlWired control={form.control as never} />
		</ReactFrame>
	)
}

function PortHostEmpty() {
	return (
		<PortFrame>
			<Island
				component={LauncherHostControlWiredPort}
				props={{ hostId: null, agent: 'claude', provider: 'anthropic' }}
				islandKey="story-host-empty"
			/>
		</PortFrame>
	)
}

const hostRow = {
	id: HOST_ID,
	host_id: HOST_ID,
	user_id: USER_ID,
	host_name: 'work-laptop',
	status: 'online',
	last_seen: BigInt(Date.now()),
	update_state: null,
	machine: null,
	stats: null,
	coding_agent_usage_limits: null,
	capabilities: null,
}

// What the React control draws for one online host.
function ReactHostOnline({ disabled }: { disabled?: boolean }) {
	return (
		<LauncherHostControl
			state={{
				status: 'available',
				hosts: [
					{
						id: HOST_ID,
						label: 'work-laptop',
						isLocal: false,
						usageLimits: null,
						state: 'online',
						registered: true,
						recommended: false,
						pressure: null,
					},
				],
			}}
			selectedHostId={HOST_ID}
			isDesktopApp={false}
			disabled={disabled}
			onSelectHost={noop}
			onOpenDaemonSettings={noop}
			onLaunchDesktopApp={noop}
			onDownloadDesktopApp={noop}
			onBlur={noop}
		/>
	)
}

function PortHostOnline({ disabled }: { disabled?: boolean }) {
	const [collection] = useState(() => collectionOf([hostRow]))
	// The preview's publisher stages the real auth again whenever it changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the port reads only the user's id of the auth.
	stageBridge(AuthBridge, { user: { id: USER_ID } } as never)
	// SAFETY: a story: the port reads only the online hosts collection of the sync context.
	stageBridge(SyncBridge, { onlineHostsCollection: collection } as never)
	return (
		<Island
			component={LauncherHostControlWiredPort}
			props={{ hostId: HOST_ID, agent: 'claude', provider: 'anthropic', disabled }}
			islandKey="story-host-online"
		/>
	)
}

export const ReactAgentClaude: Story = { render: () => <ReactAgent agent="claude" /> }
export const PortAgentClaude: Story = { render: () => <PortAgent agent="claude" /> }
export const ReactAgentCodelayer: Story = { render: () => <ReactAgent agent="codelayer" /> }
export const PortAgentCodelayer: Story = { render: () => <PortAgent agent="codelayer" /> }
export const ReactAgentDisabled: Story = { render: () => <ReactAgent agent="claude" disabled /> }
export const PortAgentDisabled: Story = { render: () => <PortAgent agent="claude" disabled /> }

export const ReactHostNone: Story = { render: () => <ReactHostEmpty /> }
export const PortHostNone: Story = { render: () => <PortHostEmpty /> }
export const ReactHostOnlineOne: Story = { render: () => <ReactHostOnline /> }
export const PortHostOnlineOne: Story = { render: () => <PortHostOnline /> }
export const ReactHostOnlineDisabled: Story = { render: () => <ReactHostOnline disabled /> }
export const PortHostOnlineDisabled: Story = { render: () => <PortHostOnline disabled /> }
