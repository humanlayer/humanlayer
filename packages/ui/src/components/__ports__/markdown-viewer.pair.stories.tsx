import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { MarkdownViewer } from '../../markdown-viewer/MarkdownViewer'
import { MARKDOWN_COMMENTS, MARKDOWN_SAMPLE, MarkdownViewerPairDemo } from './markdown-viewer.pair.ui'

const meta = { title: 'Ports/MarkdownViewer', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const ReactDefault: Story = {
  render: () => (
    <div className="w-[720px] p-4">
      <MarkdownViewer content={MARKDOWN_SAMPLE} />
    </div>
  ),
}
export const PortDefault: Story = {
  render: () => <Island component={MarkdownViewerPairDemo} props={{}} />,
}

export const ReactComments: Story = {
  render: () => (
    <div className="w-[720px] p-4">
      <MarkdownViewer content={MARKDOWN_SAMPLE} comments={MARKDOWN_COMMENTS} />
    </div>
  ),
}
export const PortComments: Story = {
  render: () => <Island component={MarkdownViewerPairDemo} props={{ comments: MARKDOWN_COMMENTS }} />,
}

export const ReactNoGutter: Story = {
  render: () => (
    <div className="w-[720px] p-4">
      <MarkdownViewer content={MARKDOWN_SAMPLE} hideCommentGutter />
    </div>
  ),
}
export const PortNoGutter: Story = {
  render: () => <Island component={MarkdownViewerPairDemo} props={{ hideCommentGutter: true }} />,
}
