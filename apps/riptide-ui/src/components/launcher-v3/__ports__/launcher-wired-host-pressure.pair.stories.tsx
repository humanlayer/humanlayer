import { Button } from '@humanlayer/ui/components/button'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { useState } from 'react'

import { HostPressureNotice } from '@/components/host-stats/HostStatsMeters'
import { AuthBridge, SyncBridge } from '@/effect-ui/bridge-keys'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { formatGb, formatProcessGroupName, formatRunningSessions, getHostPressure, heaviestByMemory } from '@/lib/host-stats'

import { LauncherHostPressureNoticeWired } from '../controls/LauncherHostPressureNoticeWired.ui'

const meta = {
	title: 'Ports/LauncherWiredHostPressure',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="w-[560px] max-w-full p-4">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const GB = 1024 * 1024 * 1024
const USER_ID = 'user-1'
const HEAVY_ID = 'host-heavy'
const SPARE_ID = 'host-spare'

const machine = { os: 'darwin', arch: 'arm64', cpuModel: 'Apple M3', cpuCores: 8, memTotalBytes: 16 * GB, uptimeSec: 1 }
const statsAt = (capturedAt: number, memUsedBytes: number) => ({
	capturedAt,
	cpuPct: 40,
	memUsedBytes,
	memTotalBytes: 16 * GB,
	sessionCount: 2,
	topProcesses: [{ name: 'node', processCount: 4, cpuPct: 41.5, memBytes: 3.2 * GB, startedByDaemon: true }],
})

// The hosts of the user, fresh for the minute a story is shown.
function hostRows(now: number, withSpare: boolean) {
	const heavy = {
		host_id: HEAVY_ID,
		user_id: USER_ID,
		host_name: 'work-laptop',
		status: 'online',
		machine,
		stats: statsAt(now, 14.6 * GB),
	}
	const spare = {
		host_id: SPARE_ID,
		user_id: USER_ID,
		host_name: 'build-box',
		status: 'online',
		machine,
		stats: statsAt(now, 4.8 * GB),
	}
	return withSpare ? [heavy, spare] : [heavy]
}

function hostCollection(rows: ReturnType<typeof hostRows>) {
	return createCollection<(typeof rows)[number], string>({
		id: `launcher-host-pressure-${crypto.randomUUID()}`,
		getKey: (row) => row.host_id,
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

// What the React control computes from the selected host's row, written out for the story's rows.
function ReactHostPressure({ withSpare }: { withSpare: boolean }) {
	const [now] = useState(() => Date.now())
	const [selected] = useState(() => hostRows(now, withSpare)[0])
	const pressure = getHostPressure(selected.stats, selected.machine, now)
	useSettingsStore.setState({ hostStatsEnabled: true })
	if (!pressure) return null
	const heaviest = heaviestByMemory(pressure.topProcesses)
	const heaviestDetail = heaviest
		? ` Most memory: ${formatProcessGroupName(heaviest)}, ${formatGb(heaviest.memBytes)}.`
		: ''
	return (
		<HostPressureNotice
			level={pressure.memLevel}
			title="work-laptop is low on memory"
			detail={`${pressure.memPct}% of memory used · ${formatRunningSessions(pressure.sessionCount)}. A new session here may run slowly or fail to start.${heaviestDetail}`}
			actions={
				withSpare ? (
					<Button
						type="button"
						size="sm"
						variant="outline"
						className="h-6 rounded-none font-mono text-[10px] uppercase tracking-wider"
					>
						Use build-box instead
					</Button>
				) : null
			}
		/>
	)
}

function PortHostPressure({ withSpare }: { withSpare: boolean }) {
	const [hostId, setHostId] = useState(HEAVY_ID)
	const [collection] = useState(() => hostCollection(hostRows(Date.now(), withSpare)))
	// The preview's publisher stages the real auth again whenever it changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	useSettingsStore.setState({ hostStatsEnabled: true })
	// SAFETY: a story: the port reads only the user's id of the auth.
	stageBridge(AuthBridge, { user: { id: USER_ID } } as never)
	// SAFETY: a story: the port reads only the online hosts collection of the sync context.
	stageBridge(SyncBridge, { onlineHostsCollection: collection } as never)
	return (
		<Island
			component={LauncherHostPressureNoticeWired}
			props={{ hostId }}
			onEmit={(event) => {
				if (event._tag === 'PickedAlternativeHost') setHostId(event.hostId)
			}}
		/>
	)
}

export const ReactAlternative: Story = { render: () => <ReactHostPressure withSpare /> }
export const PortAlternative: Story = { render: () => <PortHostPressure withSpare /> }
export const ReactNoAlternative: Story = { render: () => <ReactHostPressure withSpare={false} /> }
export const PortNoAlternative: Story = { render: () => <PortHostPressure withSpare={false} /> }
