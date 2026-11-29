import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { LauncherProgress, type LauncherProgressOperation, type LauncherProgressRecovery } from '../progress/LauncherProgress'
import { LauncherProgressDemo } from './launcher-progress.pair.ui'

const meta = {
	title: 'Ports/LauncherProgress',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="w-[680px] max-w-full">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const running: LauncherProgressOperation[] = [
	{ id: 'a', name: 'Creating task', status: 'success' },
	{ id: 'b', name: 'Starting session', status: 'running' },
	{ id: 'c', name: 'Uploading files', status: 'pending' },
]
const failed: LauncherProgressOperation[] = [
	{ id: 'a', name: 'Creating task', status: 'success' },
	{ id: 'b', name: 'Starting session', status: 'error' },
]
const skipped: LauncherProgressOperation[] = [{ id: 'a', name: 'Linking ticket', status: 'skipped' }]
const done: LauncherProgressOperation[] = [{ id: 'a', name: 'Creating task', status: 'success' }]
const pending: LauncherProgressOperation[] = [{ id: 'a', name: 'Creating task', status: 'pending' }]
const uncertain: LauncherProgressRecovery = {
	kind: 'uncertain-persistence',
	message: 'Could not confirm the task was saved. Retry or skip.',
}
const definite: LauncherProgressRecovery = { kind: 'definite-failure', message: 'Could not start the session.' }

const noop = () => {}

function ReactView({ operations, recovery }: { operations: LauncherProgressOperation[]; recovery: LauncherProgressRecovery | null }) {
	return <LauncherProgress operations={operations} recovery={recovery} onRetry={noop} onSkip={noop} onReset={noop} />
}

function PortView({ operations, recovery }: { operations: LauncherProgressOperation[]; recovery: LauncherProgressRecovery | null }) {
	return <Island component={LauncherProgressDemo} props={{ operations, recovery }} />
}

export const ReactRunning: Story = { render: () => <ReactView operations={running} recovery={null} /> }
export const PortRunning: Story = { render: () => <PortView operations={running} recovery={null} /> }
export const ReactFailed: Story = { render: () => <ReactView operations={failed} recovery={null} /> }
export const PortFailed: Story = { render: () => <PortView operations={failed} recovery={null} /> }
export const ReactSkipped: Story = { render: () => <ReactView operations={skipped} recovery={null} /> }
export const PortSkipped: Story = { render: () => <PortView operations={skipped} recovery={null} /> }
export const ReactDone: Story = { render: () => <ReactView operations={done} recovery={null} /> }
export const PortDone: Story = { render: () => <PortView operations={done} recovery={null} /> }
export const ReactPending: Story = { render: () => <ReactView operations={pending} recovery={null} /> }
export const PortPending: Story = { render: () => <PortView operations={pending} recovery={null} /> }
export const ReactUncertain: Story = { render: () => <ReactView operations={failed} recovery={uncertain} /> }
export const PortUncertain: Story = { render: () => <PortView operations={failed} recovery={uncertain} /> }
export const ReactDefinite: Story = { render: () => <ReactView operations={failed} recovery={definite} /> }
export const PortDefinite: Story = { render: () => <PortView operations={failed} recovery={definite} /> }
