import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { FakeMacTrafficLights } from '../../dev/FakeMacTrafficLights'
import { HostMeter, HostPressureNotice, HostStatBar } from '../HostStatsMeters'
import { HostStatsDemo } from './host-stats.pair.ui'

const meta = {
	title: 'Ports/HostStats',
	parameters: { layout: 'padded' },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const ReactMeters: Story = {
	render: () => (
		<div className="flex flex-col gap-2">
			<HostMeter label="cpu" pct={23} level="ok" />
			<HostMeter label="mem" pct={71} level="warn" />
			<HostMeter label="disk" pct={140} level="crit" className="w-full" />
			<HostMeter label="cpu" pct={40} level="ok" showLabel={false} />
		</div>
	),
}
export const PortMeters: Story = {
	render: () => <Island component={HostStatsDemo} props={{ variant: 'meters' }} />,
}

export const ReactStatBars: Story = {
	render: () => (
		<div className="flex w-72 flex-col gap-4">
			<HostStatBar label="cpu" value="23%" pct={23} level="ok" />
			<HostStatBar
				label="memory"
				value="71%"
				pct={71}
				level="warn"
				selfPct={18}
				sub="11.4 of 16.0 GB"
				spark={[10, 30, 55, 80, 95, 60]}
				sparkCriticalAt={90}
			/>
			<HostStatBar label="disk" value="97%" pct={97} level="crit" sub="12 GB free" className="mt-2" />
		</div>
	),
}
export const PortStatBars: Story = {
	render: () => <Island component={HostStatsDemo} props={{ variant: 'stat-bars' }} />,
}

export const ReactNotices: Story = {
	render: () => (
		<div className="w-96">
			<HostPressureNotice title="Host is low on memory" detail="71% of memory used" />
			<HostPressureNotice
				title="Host is out of memory"
				detail="97% of memory used"
				level="crit"
				actions={
					<>
						<button type="button" className="h-6 border px-2 text-[10px]">
							Use another host
						</button>
						<button type="button" className="h-6 border px-2 text-[10px]">
							Dismiss
						</button>
					</>
				}
			/>
		</div>
	),
}
export const PortNotices: Story = {
	render: () => <Island component={HostStatsDemo} props={{ variant: 'notices' }} />,
}

export const ReactTrafficLights: Story = {
	render: () => (
		<div className="relative h-16 w-64">
			<FakeMacTrafficLights />
		</div>
	),
}
export const PortTrafficLights: Story = {
	render: () => <Island component={HostStatsDemo} props={{ variant: 'traffic-lights' }} />,
}
