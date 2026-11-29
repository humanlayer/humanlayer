import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ComponentProps } from 'react'

import { HostUpdateControl } from '../HostUpdateControl'
import { ReactHostUpdateControl } from './ReactHostUpdateControl.reference'

const meta = {
	title: 'Ports/HostUpdateControl',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="flex h-72 w-[640px] items-start gap-3 rounded-md bg-muted/50 px-3 py-2">
				<div className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-green-500" />
				<span className="min-w-0 flex-1 truncate text-sm">mac-mini</span>
				<span className="text-xs font-medium text-green-600">Online</span>
				<Story />
				<span className="text-xs text-muted-foreground">after</span>
			</div>
		),
	],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

type Props = ComponentProps<typeof HostUpdateControl>

const base: Props = {
	updateState: 'outdated',
	updatable: true,
	targetDaemonVersion: '1.4.0',
	updateError: null,
	installCommand: 'curl -fsSL https://example.com/install.sh | sh',
	isRequesting: false,
	activeSessionCount: 0,
	oldSelfUpdater: false,
	onRequestUpdate: () => {},
}

const pair = (name: string, overrides: Partial<Props>): Record<string, Story> => ({
	[`React${name}`]: { render: () => <ReactHostUpdateControl {...base} {...overrides} /> },
	[`Port${name}`]: { render: () => <HostUpdateControl {...base} {...overrides} /> },
})

const stories = {
	...pair('Updatable', {}),
	...pair('Requesting', { isRequesting: true }),
	...pair('Updating', { updateState: 'requested' }),
	...pair('Installing', { updateState: 'installing' }),
	...pair('Failed', { updateState: 'failed', updateError: 'The daemon exited before it finished installing.' }),
	...pair('FailedNoReason', { updateState: 'failed' }),
	...pair('FailedNotUpdatable', { updateState: 'failed', updatable: false, updateError: 'Install failed.' }),
	...pair('Manual', { updatable: false }),
	...pair('Current', { updateState: 'current' }),
}

export const ReactUpdatable = stories.ReactUpdatable!
export const PortUpdatable = stories.PortUpdatable!
export const ReactRequesting = stories.ReactRequesting!
export const PortRequesting = stories.PortRequesting!
export const ReactUpdating = stories.ReactUpdating!
export const PortUpdating = stories.PortUpdating!
export const ReactInstalling = stories.ReactInstalling!
export const PortInstalling = stories.PortInstalling!
export const ReactFailed = stories.ReactFailed!
export const PortFailed = stories.PortFailed!
export const ReactFailedNoReason = stories.ReactFailedNoReason!
export const PortFailedNoReason = stories.PortFailedNoReason!
export const ReactFailedNotUpdatable = stories.ReactFailedNotUpdatable!
export const PortFailedNotUpdatable = stories.PortFailedNotUpdatable!
export const ReactManual = stories.ReactManual!
export const PortManual = stories.PortManual!
export const ReactCurrent = stories.ReactCurrent!
export const PortCurrent = stories.PortCurrent!
