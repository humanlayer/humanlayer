import type { Meta, StoryObj } from '@storybook/react'
import { MessageSquarePlus, X } from 'lucide-react'

import { ArtifactDocument } from '../../artifact-viewer-v2/layout/ArtifactDocument'
import { ArtifactViewerV2 } from '../../artifact-viewer-v2/layout/ArtifactViewerV2'
import { ArtifactOutline } from '../../artifact-viewer-v2/toc/ArtifactOutline'
import { SelectionToolbar } from '../../artifact-viewer-v2/toolbar/SelectionToolbar'
import { ArtifactFocusHotkeyLegend } from '../../artifact-viewer-v2/viewer/ArtifactFocusHotkeyLegend'
import { Island } from '../../effect-ui/Island'
import { Button } from '../button'
import { LegendDemo, nestedItems, OutlineDemo, ShellDemo, ToolbarDemo } from './artifact-viewer-v2.pair.ui'

const meta = { title: 'Ports/ArtifactViewerV2', parameters: { layout: 'padded' } } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const ReactOutline = ({ active, empty }: { active: string | null; empty: boolean }) => (
  <div style={{ height: '24rem', display: 'flex' }}>
    <ArtifactOutline items={empty ? [] : nestedItems} activeItemId={active} onItemClick={noop} />
  </div>
)

export const ReactOutlineNested: Story = { render: () => <ReactOutline active={null} empty={false} /> }
export const PortOutlineNested: Story = {
  render: () => <Island component={OutlineDemo} props={{ active: null, empty: false }} />,
}
export const ReactOutlineActive: Story = { render: () => <ReactOutline active="h3-selection-plumbing" empty={false} /> }
export const PortOutlineActive: Story = {
  render: () => <Island component={OutlineDemo} props={{ active: 'h3-selection-plumbing', empty: false }} />,
}
export const ReactOutlineEmpty: Story = { render: () => <ReactOutline active={null} empty /> }
export const PortOutlineEmpty: Story = {
  render: () => <Island component={OutlineDemo} props={{ active: null, empty: true }} />,
}

export const ReactToolbar: Story = {
  render: () => (
    <div style={{ height: '12rem', position: 'relative' }}>
      <SelectionToolbar rect={new DOMRect(240, 96, 160, 20)}>
        <Button variant="ghost" size="sm" onClick={noop}>
          <MessageSquarePlus className="mr-1 h-3.5 w-3.5" />
          Comment
        </Button>
        <Button variant="ghost" size="icon" aria-label="Dismiss selection" onClick={noop}>
          <X className="h-3.5 w-3.5" />
        </Button>
      </SelectionToolbar>
    </div>
  ),
}
export const PortToolbar: Story = { render: () => <Island component={ToolbarDemo} props={{}} /> }

export const ReactLegendExpanded: Story = {
  render: () => (
    <div style={{ position: 'relative', height: '24rem', width: '24rem' }}>
      <ArtifactFocusHotkeyLegend collapsed={false} onToggle={noop} />
    </div>
  ),
}
export const PortLegendExpanded: Story = {
  render: () => <Island component={LegendDemo} props={{ collapsed: false }} />,
}
export const ReactLegendCollapsed: Story = {
  render: () => (
    <div style={{ position: 'relative', height: '24rem', width: '24rem' }}>
      <ArtifactFocusHotkeyLegend collapsed onToggle={noop} />
    </div>
  ),
}
export const PortLegendCollapsed: Story = {
  render: () => <Island component={LegendDemo} props={{ collapsed: true }} />,
}

export const ReactShell: Story = {
  render: () => (
    <ArtifactViewerV2 className="h-64 w-96">
      <ArtifactDocument className="p-2">
        <p>Document body</p>
      </ArtifactDocument>
    </ArtifactViewerV2>
  ),
}
export const PortShell: Story = { render: () => <Island component={ShellDemo} props={{}} /> }
