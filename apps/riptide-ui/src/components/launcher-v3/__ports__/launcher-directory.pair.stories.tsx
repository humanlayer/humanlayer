import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import {
	LauncherDirectoryControl,
	type LauncherDirectoryControlState,
	type LauncherDirectoryProjectOption,
} from '../controls/LauncherDirectoryControl'
import { LauncherDirectoryControl as LauncherDirectoryControlPort } from '../controls/LauncherDirectoryControl.ui'

const meta = {
	title: 'Ports/LauncherDirectory',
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

const noop = () => {}

const projects: LauncherDirectoryProjectOption[] = [
	{ id: 'p1', name: 'Marketing site', repositoryCount: 1 },
	{ id: 'p2', name: 'Platform', repositoryCount: 3 },
]

const ready: LauncherDirectoryControlState = {
	status: 'ready',
	useFilesystem: false,
	recentDirectories: ['/Users/dev/code/web', '/Users/dev/code/api'],
	projects,
}
const readyFilesystem: LauncherDirectoryControlState = { ...ready, useFilesystem: true }
const hostRequired: LauncherDirectoryControlState = { status: 'host-required' }

const reactProps = {
	onOpenChange: noop,
	onChange: noop,
	onConfirm: noop,
	onBlur: noop,
	onPickDirectory: noop,
	onSelectRecent: noop,
	onSelectProject: noop,
}

export const ReactDirectory: Story = {
	render: () => (
		<LauncherDirectoryControl
			{...reactProps}
			state={ready}
			value="/Users/dev/code/humanlayer"
			searchValue=""
			selectedProject={null}
			open={false}
		/>
	),
}
export const PortDirectory: Story = {
	render: () => (
		<Island
			component={LauncherDirectoryControlPort}
			props={{
				state: ready,
				value: '/Users/dev/code/humanlayer',
				searchValue: '',
				selectedProject: null,
				open: false,
			}}
		/>
	),
}

export const ReactProject: Story = {
	render: () => (
		<LauncherDirectoryControl
			{...reactProps}
			state={ready}
			value=""
			searchValue=""
			selectedProject={projects[1] ?? null}
			open={false}
		/>
	),
}
export const PortProject: Story = {
	render: () => (
		<Island
			component={LauncherDirectoryControlPort}
			props={{ state: ready, value: '', searchValue: '', selectedProject: projects[1] ?? null, open: false }}
		/>
	),
}

export const ReactDisabled: Story = {
	render: () => (
		<LauncherDirectoryControl
			{...reactProps}
			state={ready}
			value=""
			searchValue=""
			selectedProject={null}
			open={false}
			disabled
		/>
	),
}
export const PortDisabled: Story = {
	render: () => (
		<Island
			component={LauncherDirectoryControlPort}
			props={{ state: ready, value: '', searchValue: '', selectedProject: null, open: false, disabled: true }}
		/>
	),
}

export const ReactOpen: Story = {
	render: () => (
		<LauncherDirectoryControl
			{...reactProps}
			state={ready}
			value="/Users/dev/code/humanlayer"
			searchValue=""
			selectedProject={null}
			open
			onCreateProject={noop}
		/>
	),
}
export const PortOpen: Story = {
	render: () => (
		<Island
			component={LauncherDirectoryControlPort}
			props={{
				state: ready,
				value: '/Users/dev/code/humanlayer',
				searchValue: '',
				selectedProject: null,
				open: true,
			}}
		/>
	),
}

export const ReactOpenFilesystem: Story = {
	render: () => (
		<LauncherDirectoryControl
			{...reactProps}
			state={readyFilesystem}
			value="/Users/dev/code/humanlayer"
			searchValue=""
			selectedProject={null}
			open
			onCreateProject={noop}
		/>
	),
}
export const PortOpenFilesystem: Story = {
	render: () => (
		<Island
			component={LauncherDirectoryControlPort}
			props={{
				state: readyFilesystem,
				value: '/Users/dev/code/humanlayer',
				searchValue: '',
				selectedProject: null,
				open: true,
				createProjectEnabled: true,
			}}
		/>
	),
}

export const ReactOpenSearch: Story = {
	render: () => (
		<LauncherDirectoryControl
			{...reactProps}
			state={ready}
			value=""
			searchValue="plat"
			selectedProject={null}
			open
		/>
	),
}
export const PortOpenSearch: Story = {
	render: () => (
		<Island
			component={LauncherDirectoryControlPort}
			props={{ state: ready, value: '', searchValue: 'plat', selectedProject: null, open: true }}
		/>
	),
}

export const ReactOpenHostRequired: Story = {
	render: () => (
		<LauncherDirectoryControl
			{...reactProps}
			state={hostRequired}
			value=""
			searchValue=""
			selectedProject={null}
			open
		/>
	),
}
export const PortOpenHostRequired: Story = {
	render: () => (
		<Island
			component={LauncherDirectoryControlPort}
			props={{ state: hostRequired, value: '', searchValue: '', selectedProject: null, open: true }}
		/>
	),
}
