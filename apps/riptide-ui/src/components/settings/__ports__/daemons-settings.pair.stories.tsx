import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext } from '@/components/providers/SyncContext'
import { AuthBridge, SyncBridge } from '@/effect-ui/bridge-keys'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { DaemonsSettingsSection } from '../DaemonsSettingsSection'
import { ReactDaemonsSettingsSection } from './ReactDaemonsSettingsSection.reference'

const meta = { title: 'Ports/DaemonsSettings', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const USER_ID = 'user-story'
const ORGANIZATION_ID = '00000000-0000-4000-8000-000000000001'
const GB = 1024 * 1024 * 1024

interface HostFixture {
	readonly host_id: string
	readonly organization_id: string
	readonly user_id: string
	readonly host_name: string | null
	readonly last_seen: bigint
	readonly status: 'online' | 'offline'
	readonly daemon_version: string | null
	readonly distribution: 'cli' | 'desktop' | null
	readonly can_self_update: boolean | null
	readonly update_state: null
	readonly update_error: null
	readonly machine: {
		readonly os: string
		readonly arch: string
		readonly cpuModel: string
		readonly cpuCores: number
		readonly memTotalBytes: number
		readonly uptimeSec: number
	} | null
	readonly stats: Record<string, unknown> | null
	readonly coding_agent_usage_limits: null
	readonly capabilities: string[] | null
}

// The rows are made when the story renders, so "online" and "fresh sample" hold for as long as the shot takes.
const hostFixtures = (): HostFixture[] => {
	const now = Date.now()
	const common = {
		organization_id: ORGANIZATION_ID,
		user_id: USER_ID,
		update_state: null,
		update_error: null,
		coding_agent_usage_limits: null,
		capabilities: null,
		distribution: 'cli',
		can_self_update: true,
	} as const
	return [
		{
			...common,
			host_id: 'a1b2c3d4-0000-4000-8000-000000000001',
			host_name: 'build-box',
			last_seen: BigInt(now),
			status: 'online',
			daemon_version: '0.200.0',
			machine: {
				os: 'macOS 15.1',
				arch: 'arm64',
				cpuModel: 'Apple M3 Max',
				cpuCores: 16,
				memTotalBytes: 64 * GB,
				uptimeSec: 3 * 86_400,
			},
			stats: {
				capturedAt: now,
				cpuPct: 37,
				memUsedBytes: 41 * GB,
				memTotalBytes: 64 * GB,
				memDaemonTreeBytes: 9 * GB,
				load1: 3.4,
				load5: 2.9,
				load15: 2.1,
				diskFreeBytes: 210 * GB,
				diskTotalBytes: 500 * GB,
				sessionCount: 2,
				topProcesses: [
					{ name: 'node', processCount: 4, cpuPct: 21.5, memBytes: 3.2 * GB, startedByDaemon: true },
					{ name: 'claude', processCount: 1, cpuPct: 7.25, memBytes: 0.9 * GB, startedByDaemon: true },
				],
			},
		},
		{
			...common,
			host_id: 'b2c3d4e5-0000-4000-8000-000000000002',
			host_name: 'old-laptop',
			last_seen: BigInt(now),
			status: 'online',
			daemon_version: '0.199.0',
			machine: null,
			stats: null,
		},
		{
			...common,
			host_id: 'c3d4e5f6-0000-4000-8000-000000000003',
			host_name: null,
			last_seen: BigInt(now - 3_600_000),
			status: 'offline',
			daemon_version: null,
			machine: null,
			stats: null,
		},
	]
}

const hostsCollection = (rows: readonly HostFixture[]) =>
	createCollection<HostFixture, string>({
		id: `daemons-settings-hosts-${crypto.randomUUID()}`,
		getKey: (row) => row.host_id,
		startSync: true,
		sync: {
			sync: ({ begin, write, commit, markReady }) => {
				begin()
				for (const value of rows) {
					write({ type: 'insert', value })
				}
				commit()
				markReady()
			},
		},
	})

const emptyCollection = () =>
	createCollection<{ id: string }, string>({
		id: `daemons-settings-empty-${crypto.randomUUID()}`,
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

function useStaged(input: { readonly hosts: boolean; readonly hostStatsEnabled: boolean }) {
	const [staged] = useState(() => {
		useSettingsStore.setState({ hostStatsEnabled: input.hostStatsEnabled, localDaemonEnabled: true })
		return {
			onlineHostsCollection: hostsCollection(input.hosts ? hostFixtures() : []),
			sessionsCollection: emptyCollection(),
		}
	})
	return staged
}

function ReactFrame({ hosts, hostStatsEnabled, children }: ReactFrameProps) {
	const sync = useStaged({ hosts, hostStatsEnabled })
	// SAFETY: a story: the page reads only the two collections staged above.
	return <SyncContext.Provider value={sync as never}>{children}</SyncContext.Provider>
}

function PortFrame({ hosts, hostStatsEnabled, children }: ReactFrameProps) {
	const sync = useStaged({ hosts, hostStatsEnabled })
	const auth = useAuth()
	// SAFETY: a story: the page reads only the user's id and the organization from the signed-in user.
	const user = { id: USER_ID } as never
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	stageBridge(AuthBridge, { ...auth, user, organizationId: ORGANIZATION_ID })
	// SAFETY: as above.
	stageBridge(SyncBridge, sync as never)
	return children
}

interface ReactFrameProps {
	readonly hosts: boolean
	readonly hostStatsEnabled: boolean
	readonly children: ReactNode
}

export const ReactHosts: Story = {
	render: () => (
		<ReactFrame hosts hostStatsEnabled>
			<ReactDaemonsSettingsSection user={{ id: USER_ID }} organizationId={ORGANIZATION_ID} />
		</ReactFrame>
	),
}
// The adapter: the Island over the port.
export const PortHosts: Story = {
	render: () => (
		<PortFrame hosts hostStatsEnabled>
			<DaemonsSettingsSection />
		</PortFrame>
	),
}

export const ReactHostsStatsOff: Story = {
	render: () => (
		<ReactFrame hosts hostStatsEnabled={false}>
			<ReactDaemonsSettingsSection user={{ id: USER_ID }} organizationId={ORGANIZATION_ID} />
		</ReactFrame>
	),
}
export const PortHostsStatsOff: Story = {
	render: () => (
		<PortFrame hosts hostStatsEnabled={false}>
			<DaemonsSettingsSection />
		</PortFrame>
	),
}

export const ReactNoHosts: Story = {
	render: () => (
		<ReactFrame hosts={false} hostStatsEnabled>
			<ReactDaemonsSettingsSection user={{ id: USER_ID }} organizationId={ORGANIZATION_ID} />
		</ReactFrame>
	),
}
export const PortNoHosts: Story = {
	render: () => (
		<PortFrame hosts={false} hostStatsEnabled>
			<DaemonsSettingsSection />
		</PortFrame>
	),
}
