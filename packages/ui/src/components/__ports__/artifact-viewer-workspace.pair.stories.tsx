import type { Meta, StoryObj } from '@storybook/react'

import '../../artifact-viewer-v2/artifact-viewer-v2.css'
import { ArtifactViewerWorkspace } from '../../artifact-viewer-v2/layout/ArtifactViewerWorkspace'
import { Island } from '../../effect-ui/Island'
import {
  ArtifactViewerWorkspaceDemo,
  type ArtifactViewerWorkspaceVariant,
} from './artifact-viewer-workspace.pair.ui'

const meta = { title: 'Ports/ArtifactViewerWorkspace', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

function ReactDemo({ variant }: { variant: typeof ArtifactViewerWorkspaceVariant.Type }) {
  const hasOutline = variant === 'outline' || variant === 'both'
  const hasRail = variant === 'rail' || variant === 'both'
  return (
    <div className="h-64 w-[900px] border">
      <ArtifactViewerWorkspace
        layoutId={`pair-${variant}`}
        outline={hasOutline ? <nav className="p-2 text-sm">Outline</nav> : undefined}
        rail={hasRail ? <aside className="p-2 text-sm">Review rail</aside> : undefined}
      >
        <article className="p-4">Document body</article>
      </ArtifactViewerWorkspace>
    </div>
  )
}

const port = (variant: typeof ArtifactViewerWorkspaceVariant.Type): Story => ({
  render: () => <Island component={ArtifactViewerWorkspaceDemo} props={{ variant }} />,
})

export const ReactDocument: Story = { render: () => <ReactDemo variant="document" /> }
export const PortDocument = port('document')
export const ReactOutline: Story = { render: () => <ReactDemo variant="outline" /> }
export const PortOutline = port('outline')
export const ReactRail: Story = { render: () => <ReactDemo variant="rail" /> }
export const PortRail = port('rail')
export const ReactBoth: Story = { render: () => <ReactDemo variant="both" /> }
export const PortBoth = port('both')
