import type { Meta, StoryObj } from '@storybook/react'
import { Island } from '../../effect-ui/Island'
import { SidebarFooterBar } from '../sidebar/SidebarFooterBar'
import { SidebarScrollArea } from '../sidebar/SidebarScrollArea'
import { SidebarShell } from '../sidebar/SidebarShell'
import { SidebarShellDemo } from './sidebar-shell.pair.ui'

const meta = {
  title: 'Ports/SidebarShell',
  parameters: { layout: 'centered' },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const ReactDefault: Story = {
  render: () => (
    <div className="h-80 w-64 border border-border">
      <SidebarShell>
        <div className="px-3 py-2 text-xs">Header</div>
        <SidebarScrollArea>
          {Array.from({ length: 30 }, (_, index) => (
            <div key={index} className="px-3 py-1 text-sm">{`Row ${index}`}</div>
          ))}
        </SidebarScrollArea>
        <SidebarFooterBar>
          <span>Footer</span>
          <span>v1</span>
        </SidebarFooterBar>
      </SidebarShell>
    </div>
  ),
}

export const PortDefault: Story = {
  render: () => <Island component={SidebarShellDemo} props={{}} />,
}
