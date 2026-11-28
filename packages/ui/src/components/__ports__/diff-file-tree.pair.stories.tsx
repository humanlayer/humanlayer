import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { DiffFileTree } from '../diff-review/DiffFileTree'
import { DiffFileTree as DiffFileTreePort } from '../diff-review/DiffFileTree.ui'
import type { DiffFileTreeItem } from '../diff-review/diff-file-tree.types'

const meta: Meta = { title: 'Ports/DiffFileTree', parameters: { layout: 'centered' } }
export default meta
type Story = StoryObj

const files: DiffFileTreeItem[] = [
  { path: 'apps/riptide-ui/src/routes/index.tsx', status: 'modified', openCommentCount: 2 },
  { path: 'apps/riptide-ui/src/components/new-panel.tsx', status: 'added' },
  { path: 'apps/riptide-api/src/routes/get.ts', status: 'modified', openCommentCount: 1 },
  { path: 'packages/ui/src/old.ts', status: 'deleted' },
  { path: 'packages/ui/src/renamed.ts', status: 'renamed' },
  { path: 'README.md', status: 'modified' },
  { path: 'maps', status: 'modified' },
  { path: 'maps/index.ts', status: 'added' },
]

const Frame = ({ children }: { children: React.ReactNode }) => (
  <div className="h-80 w-80 border border-border bg-background">{children}</div>
)

export const ReactTree: Story = {
  render: () => (
    <Frame>
      <DiffFileTree files={files} selectedPath="packages/ui/src/renamed.ts" />
    </Frame>
  ),
}

export const PortTree: Story = {
  render: () => (
    <Frame>
      <Island component={DiffFileTreePort} props={{ files, selectedPath: 'packages/ui/src/renamed.ts' }} />
    </Frame>
  ),
}

export const ReactGivenOrder: Story = {
  render: () => (
    <Frame>
      <DiffFileTree files={[...files].reverse()} order="given" />
    </Frame>
  ),
}

export const PortGivenOrder: Story = {
  render: () => (
    <Frame>
      <Island component={DiffFileTreePort} props={{ files: [...files].reverse(), order: 'given' }} />
    </Frame>
  ),
}

export const ReactMessages: Story = {
  render: () => (
    <div className="flex w-80 flex-col gap-2">
      <DiffFileTree files={[]} status="loading" />
      <DiffFileTree files={[]} status="unavailable" />
      <DiffFileTree files={[]} />
      <DiffFileTree files={files} error={new Error('boom')} />
    </div>
  ),
}

export const PortMessages: Story = {
  render: () => (
    <div className="flex w-80 flex-col gap-2">
      <Island component={DiffFileTreePort} props={{ files: [], status: 'loading' }} islandKey="loading" />
      <Island component={DiffFileTreePort} props={{ files: [], status: 'unavailable' }} islandKey="unavailable" />
      <Island component={DiffFileTreePort} props={{ files: [] }} islandKey="empty" />
      <Island component={DiffFileTreePort} props={{ files, error: new Error('boom') }} islandKey="error" />
    </div>
  ),
}
