import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { DiffViewToggle } from '../conversation-stream/diff-view-toggle'
import { DiffViewToggleDemo } from './diff-view-toggle.pair.ui'

const meta = { title: 'Ports/DiffViewToggle', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const ReactInline: Story = { render: () => <DiffViewToggle isSplitView={false} onToggle={() => undefined} /> }
export const PortInline: Story = {
  render: () => <Island component={DiffViewToggleDemo} props={{ isSplitView: false }} />,
}
export const ReactSplit: Story = { render: () => <DiffViewToggle isSplitView onToggle={() => undefined} /> }
export const PortSplit: Story = { render: () => <Island component={DiffViewToggleDemo} props={{ isSplitView: true }} /> }
export const ReactUnavailable: Story = {
  render: () => (
    <DiffViewToggle isSplitView={false} onToggle={() => undefined} unavailableTitle="Split view needs a wider window" />
  ),
}
export const PortUnavailable: Story = {
  render: () => (
    <Island
      component={DiffViewToggleDemo}
      props={{ isSplitView: false, unavailableTitle: 'Split view needs a wider window' }}
    />
  ),
}
