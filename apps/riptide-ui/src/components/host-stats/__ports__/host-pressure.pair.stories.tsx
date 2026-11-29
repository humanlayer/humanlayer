import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { HostPressureBadge } from '../HostPressureBadge'
import { HostTopProcesses } from '../HostTopProcesses'
import { MEM_TOTAL_BYTES, PRESSURE_CRIT, PRESSURE_OK, PRESSURE_WARN, PROCESS_GROUPS } from './host-pressure.fixtures'
import { HostPressureDemo } from './host-pressure.pair.ui'

const meta = {
	title: 'Ports/HostPressure',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="flex min-h-72 w-[36rem] items-start justify-end">
				<Story />
			</div>
		),
	],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const ReactBadgeOk: Story = {
	render: () => <HostPressureBadge hostName="work-laptop" pressure={PRESSURE_OK} />,
}
export const PortBadgeOk: Story = {
	render: () => <Island component={HostPressureDemo} props={{ variant: 'badge-ok' }} />,
}

export const ReactBadgeWarn: Story = {
	render: () => <HostPressureBadge hostName="work-laptop" pressure={PRESSURE_WARN} />,
}
export const PortBadgeWarn: Story = {
	render: () => <Island component={HostPressureDemo} props={{ variant: 'badge-warn' }} />,
}

export const ReactBadgeCrit: Story = {
	render: () => <HostPressureBadge hostName="work-laptop" pressure={PRESSURE_CRIT} />,
}
export const PortBadgeCrit: Story = {
	render: () => <Island component={HostPressureDemo} props={{ variant: 'badge-crit' }} />,
}

export const ReactBadgeOpen: Story = {
	render: () => <HostPressureBadge hostName="work-laptop" pressure={PRESSURE_CRIT} open />,
}
export const PortBadgeOpen: Story = {
	render: () => <Island component={HostPressureDemo} props={{ variant: 'badge-open' }} />,
}

export const ReactProcesses: Story = {
	render: () => <HostTopProcesses groups={PROCESS_GROUPS} memTotalBytes={MEM_TOTAL_BYTES} />,
}
export const PortProcesses: Story = {
	render: () => <Island component={HostPressureDemo} props={{ variant: 'processes' }} />,
}

export const ReactProcessesEmpty: Story = {
	render: () => <HostTopProcesses groups={[]} memTotalBytes={MEM_TOTAL_BYTES} />,
}
export const PortProcessesEmpty: Story = {
	render: () => <Island component={HostPressureDemo} props={{ variant: 'processes-empty' }} />,
}
