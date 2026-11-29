import type { Meta, StoryObj } from '@storybook/react'

import { ArtifactVersionDiff } from '../../artifact-viewer-v2/diff/ArtifactVersionDiff'
import { Island } from '../../effect-ui/Island'
import { DiffStyleProvider } from '../diff-style-provider'
import { ArtifactVersionDiffDemo } from './artifact-version-diff.pair.ui'

const meta = { title: 'Ports/ArtifactVersionDiff', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const base = {
  sourceLabel: 'Version 1',
  destinationLabel: 'Latest',
  sourceText: '# Release\n\n- Draft API\n- Add tests\n\nThe first paragraph stays.\n',
  destinationText: '# Release\n\n- Publish API\n- Add tests\n- Update docs\n\nThe first paragraph stays.\n',
}

function ReactDiff({ diffStyle, showFileHeader }: { diffStyle: 'unified' | 'split'; showFileHeader?: boolean }) {
  return (
    <DiffStyleProvider diffStyle={diffStyle} onDiffStyleChange={() => {}}>
      <div className="h-[28rem] min-h-0 overflow-hidden border border-border bg-background">
        <ArtifactVersionDiff {...base} showFileHeader={showFileHeader} />
      </div>
    </DiffStyleProvider>
  )
}

export const ReactUnified: Story = { render: () => <ReactDiff diffStyle="unified" /> }
export const PortUnified: Story = {
  render: () => <Island component={ArtifactVersionDiffDemo} props={{ ...base, diffStyle: 'unified' }} />,
}
export const ReactSplit: Story = { render: () => <ReactDiff diffStyle="split" /> }
export const PortSplit: Story = {
  render: () => <Island component={ArtifactVersionDiffDemo} props={{ ...base, diffStyle: 'split' }} />,
}
export const ReactNoHeader: Story = { render: () => <ReactDiff diffStyle="unified" showFileHeader={false} /> }
export const PortNoHeader: Story = {
  render: () => (
    <Island component={ArtifactVersionDiffDemo} props={{ ...base, diffStyle: 'unified', showFileHeader: false }} />
  ),
}
