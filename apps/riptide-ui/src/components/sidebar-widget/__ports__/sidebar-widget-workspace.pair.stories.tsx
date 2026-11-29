import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { SidebarWidgetWorkspace } from '../SidebarWidgetWorkspace'
import { SidebarWidgetWorkspaceDemo } from './sidebar-widget-workspace.pair.ui'
import { workspaceHosts } from './sidebar-widget-workspace.fixtures'

const meta = {
	title: 'Ports/SidebarWidgetWorkspace',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="h-[420px] w-80">
				<Story />
			</div>
		),
	],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const ReactHosts: Story = { render: () => <SidebarWidgetWorkspace hosts={workspaceHosts} /> }
export const PortHosts: Story = { render: () => <Island component={SidebarWidgetWorkspaceDemo} props={{}} /> }
