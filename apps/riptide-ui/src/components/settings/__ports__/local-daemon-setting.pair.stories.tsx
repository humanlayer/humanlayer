import type { Meta, StoryObj } from '@storybook/react-vite'

import { useLocalDaemonPolicyStore } from '@/hooks/stores/localDaemonPolicyStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { LocalDaemonSetting } from '../LocalDaemonSetting'
import { ReactLocalDaemonSetting } from './ReactLocalDaemonSetting.reference'

const meta = { title: 'Ports/LocalDaemonSetting', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const seed = (localDaemonEnabled: boolean, stopStatus: 'idle' | 'stopping' | 'failed') => {
	useSettingsStore.setState({ localDaemonEnabled })
	useLocalDaemonPolicyStore.setState({ stopStatus })
}

export const ReactOn: Story = {
	render: () => {
		seed(true, 'idle')
		return <ReactLocalDaemonSetting />
	},
}
// The adapter: the Island over the port.
export const PortOn: Story = {
	render: () => {
		seed(true, 'idle')
		return <LocalDaemonSetting />
	},
}

export const ReactOff: Story = {
	render: () => {
		seed(false, 'idle')
		return <ReactLocalDaemonSetting />
	},
}
export const PortOff: Story = {
	render: () => {
		seed(false, 'idle')
		return <LocalDaemonSetting />
	},
}

export const ReactStopping: Story = {
	render: () => {
		seed(false, 'stopping')
		return <ReactLocalDaemonSetting />
	},
}
export const PortStopping: Story = {
	render: () => {
		seed(false, 'stopping')
		return <LocalDaemonSetting />
	},
}

export const ReactFailed: Story = {
	render: () => {
		seed(false, 'failed')
		return <ReactLocalDaemonSetting />
	},
}
export const PortFailed: Story = {
	render: () => {
		seed(false, 'failed')
		return <LocalDaemonSetting />
	},
}
