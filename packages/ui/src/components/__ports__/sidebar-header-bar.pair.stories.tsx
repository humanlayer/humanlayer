import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { SidebarHeaderBar } from '../sidebar/SidebarHeaderBar'
import { SidebarHeaderBarDemo } from './sidebar-header-bar.pair.ui'

const meta = { title: 'Ports/SidebarHeaderBar' } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const react = (width: number, canCreateTask: boolean, lead: boolean) => (
  <div style={{ width }}>
    <SidebarHeaderBar
      onOpenCommandPalette={() => undefined}
      onCreateTask={canCreateTask ? () => undefined : undefined}
      leadingAction={lead ? <span className="text-xs">Lead</span> : undefined}
    />
  </div>
)
const port = (width: number, canCreateTask: boolean, lead: boolean) => (
  <Island
    component={SidebarHeaderBarDemo}
    props={{ canCreateTask, withLeadingAction: lead, width }}
  />
)

export const ReactWide: Story = { render: () => react(480, true, false) }
export const PortWide: Story = { render: () => port(480, true, false) }
export const ReactMedium: Story = { render: () => react(380, true, true) }
export const PortMedium: Story = { render: () => port(380, true, true) }
export const ReactNarrow: Story = { render: () => react(300, true, true) }
export const PortNarrow: Story = { render: () => port(300, true, true) }
export const ReactNoCreate: Story = { render: () => react(480, false, false) }
export const PortNoCreate: Story = { render: () => port(480, false, false) }
