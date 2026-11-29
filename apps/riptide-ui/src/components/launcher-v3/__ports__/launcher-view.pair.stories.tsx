import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ReactNode } from 'react'

import { LauncherHostControl } from '../controls/LauncherHostControl'
import { LauncherPermissionControl } from '../controls/LauncherPermissionControl'
import {
	LauncherTrayView,
	LauncherV3Status,
	LauncherV3Submit,
	LauncherV3View,
	LauncherWorkflowSummary,
} from '../LauncherV3View'
import {
	LauncherPageDemo,
	LauncherStatusDemo,
	LauncherSubmitDemo,
	LauncherTrayDemo,
} from './launcher-view.pair.ui'

const meta = {
	title: 'Ports/LauncherView',
	parameters: { layout: 'centered' },
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const HOSTS = [
	{ id: 'local', label: 'Dexters MacBook Pro', isLocal: true },
	{ id: 'remote', label: 'Remote development host', isLocal: false },
]

const frame = (width: number, children: ReactNode) => <div style={{ width }}>{children}</div>

const ReactTray = () => (
	<LauncherTrayView key="tray">
		<LauncherPermissionControl
			key="permission"
			permissionsMode="auto"
			unavailableReasons={{}}
			onSelectPermissionsMode={noop}
			onBlur={noop}
		/>
		<LauncherHostControl
			key="host"
			state={{ status: 'available', hosts: HOSTS }}
			selectedHostId="local"
			isDesktopApp
			onSelectHost={noop}
			onOpenDaemonSettings={noop}
			onLaunchDesktopApp={noop}
			onDownloadDesktopApp={noop}
			onBlur={noop}
		/>
		<LauncherWorkflowSummary key="workflow" />
		<LauncherV3Submit key="submit" />
	</LauncherTrayView>
)

export const ReactTrayWide: Story = { render: () => frame(900, <ReactTray />) }
export const PortTrayWide: Story = { render: () => frame(900, <Island component={LauncherTrayDemo} props={{}} />) }
export const ReactTrayCompact: Story = { render: () => frame(560, <ReactTray />) }
export const PortTrayCompact: Story = { render: () => frame(560, <Island component={LauncherTrayDemo} props={{}} />) }
export const ReactTrayMinimal: Story = { render: () => frame(470, <ReactTray />) }
export const PortTrayMinimal: Story = { render: () => frame(470, <Island component={LauncherTrayDemo} props={{}} />) }
export const ReactTrayOverflow: Story = { render: () => frame(340, <ReactTray />) }
export const PortTrayOverflow: Story = { render: () => frame(340, <Island component={LauncherTrayDemo} props={{}} />) }

export const ReactSubmit: Story = { render: () => <LauncherV3Submit /> }
export const PortSubmit: Story = { render: () => <Island component={LauncherSubmitDemo} props={{}} /> }
export const ReactSubmitDisabled: Story = { render: () => <LauncherV3Submit disabled /> }
export const PortSubmitDisabled: Story = { render: () => <Island component={LauncherSubmitDemo} props={{ disabled: true }} /> }
export const ReactSubmitSubmitting: Story = { render: () => <LauncherV3Submit submitting /> }
export const PortSubmitSubmitting: Story = {
	render: () => <Island component={LauncherSubmitDemo} props={{ submitting: true }} />,
}
export const ReactSubmitWaiting: Story = { render: () => <LauncherV3Submit waiting /> }
export const PortSubmitWaiting: Story = { render: () => <Island component={LauncherSubmitDemo} props={{ waiting: true }} /> }

export const ReactStatus: Story = { render: () => frame(480, <LauncherV3Status message="Pick a host to continue" />) }
export const PortStatus: Story = {
	render: () => frame(480, <Island component={LauncherStatusDemo} props={{ message: 'Pick a host to continue' }} />),
}
export const ReactStatusWaiting: Story = {
	render: () => frame(480, <LauncherV3Status message="Waiting for a task title" waiting />),
}
export const PortStatusWaiting: Story = {
	render: () =>
		frame(480, <Island component={LauncherStatusDemo} props={{ message: 'Waiting for a task title', waiting: true }} />),
}

const reactPage = (withUploads: boolean) => (
	<div style={{ width: 900, height: 700 }}>
		<LauncherV3View>
			<div key="identity">identity</div>
			<div key="prompt">prompt</div>
			{withUploads && <div key="uploads">uploads</div>}
			<div key="agent">agent</div>
			<div key="tray">tray</div>
			<div key="host-state">host-state</div>
			<div key="status">status</div>
			<div key="progress">progress</div>
			<div key="chips">chips</div>
			<div key="drafts">drafts</div>
			<div key="workflow-graph">workflow-graph</div>
			<div key="workspace">workspace</div>
		</LauncherV3View>
	</div>
)
export const ReactPage: Story = { parameters: { layout: 'fullscreen' }, render: () => reactPage(true) }
export const PortPage: Story = {
	parameters: { layout: 'fullscreen' },
	render: () => (
		<div style={{ width: 900, height: 700 }}>
			<Island component={LauncherPageDemo} props={{ withUploads: true }} />
		</div>
	),
}
