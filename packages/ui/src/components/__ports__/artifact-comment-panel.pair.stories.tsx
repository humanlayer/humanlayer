import type { Meta, StoryObj } from '@storybook/react'
import { userEvent, within } from 'storybook/test'

import { Island } from '../../effect-ui/Island'
import { ArtifactCommentPanel, NEW_COMMENT_KEY, useCommentThreads } from '../artifact-comment-panel'
import { createMockComment } from '../__stories__/comment-fixtures'
import { ArtifactCommentPanelPairDemo } from './artifact-comment-panel.pair.ui'

const inline = createMockComment({
  id: 'inline-1',
  commented_upon_block_text: 'const result = await fetchData()',
  content_text: 'This needs to be updated.',
})
const reply = createMockComment({ id: 'reply-1', reply_to_comment_id: 'inline-1', content_text: 'Agreed, fixing now.' })
const outdatedOne = createMockComment({
  id: 'outdated-1',
  commented_upon_block_text: 'function legacy()',
  content_text: 'This function is gone.',
})
const outdatedTwo = createMockComment({
  id: 'outdated-2',
  commented_upon_block_text: 'function deprecatedAPI()',
  content_text: 'This API was removed in v2.0',
})

type PanelArgs = {
  comments: ReturnType<typeof createMockComment>[]
  linePositions: Map<number, number>
  computedLineNumbers?: Map<string, number>
  newCommentY?: number
  showNewComment: boolean
}

const meta = {
  title: 'Ports/ArtifactCommentPanel',
  parameters: { layout: 'padded' },
  decorators: [
    (Story) => (
      <div className="max-w-sm min-h-96 p-4 border rounded-md">
        <Story />
      </div>
    ),
  ],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

function ReactPanel({ showNewComment, ...panelProps }: PanelArgs) {
  const { inlineThreadsFlat, generalThreads } = useCommentThreads(panelProps.comments, panelProps.computedLineNumbers)
  const panelThreads = [
    ...inlineThreadsFlat,
    ...generalThreads.filter((thread) => thread.root.commented_upon_block_text != null),
  ]
  return (
    <ArtifactCommentPanel {...panelProps}>
      {panelThreads.map(({ root, replies }) => (
        <div key={root.id} className="rounded-md border bg-card p-3 text-sm space-y-2">
          <p className="font-medium">{root.content_text}</p>
          {replies.map((r) => (
            <p key={r.id} className="text-muted-foreground">
              {r.content_text}
            </p>
          ))}
          <textarea placeholder="Reply" className="w-full rounded border p-1 text-xs" />
        </div>
      ))}
      {showNewComment && (
        <div key={NEW_COMMENT_KEY} className="rounded-md border bg-card p-3 text-sm space-y-2">
          <textarea placeholder="Add a comment" className="w-full rounded border p-1 text-xs" />
        </div>
      )}
    </ArtifactCommentPanel>
  )
}

const inlineArgs: PanelArgs = {
  comments: [inline, reply],
  computedLineNumbers: new Map([['inline-1', 12]]),
  linePositions: new Map([[12, 192]]),
  showNewComment: false,
}
const outdatedArgs: PanelArgs = {
  comments: [inline, reply, outdatedOne, outdatedTwo],
  computedLineNumbers: new Map([['inline-1', 12]]),
  linePositions: new Map([[12, 192]]),
  showNewComment: false,
}
const newCommentArgs: PanelArgs = {
  comments: [inline],
  computedLineNumbers: new Map([['inline-1', 12]]),
  linePositions: new Map([[12, 80]]),
  newCommentY: 240,
  showNewComment: true,
}

const expandOutdated = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  const canvas = within(canvasElement)
  await userEvent.click(await canvas.findByRole('button', { name: /outdated comment/i }))
}

export const ReactEmpty: Story = {
  render: () => <ReactPanel comments={[]} linePositions={new Map()} showNewComment={false} />,
}
export const PortEmpty: Story = {
  render: () => <Island component={ArtifactCommentPanelPairDemo} props={{ comments: [], linePositions: new Map(), showNewComment: false }} />,
}
export const ReactInline: Story = { render: () => <ReactPanel {...inlineArgs} /> }
export const PortInline: Story = { render: () => <Island component={ArtifactCommentPanelPairDemo} props={inlineArgs} /> }
export const ReactOutdated: Story = { render: () => <ReactPanel {...outdatedArgs} /> }
export const PortOutdated: Story = { render: () => <Island component={ArtifactCommentPanelPairDemo} props={outdatedArgs} /> }
export const ReactOutdatedExpanded: Story = { render: () => <ReactPanel {...outdatedArgs} />, play: expandOutdated }
export const PortOutdatedExpanded: Story = {
  render: () => <Island component={ArtifactCommentPanelPairDemo} props={outdatedArgs} />,
  play: expandOutdated,
}
export const ReactNewComment: Story = { render: () => <ReactPanel {...newCommentArgs} /> }
export const PortNewComment: Story = { render: () => <Island component={ArtifactCommentPanelPairDemo} props={newCommentArgs} /> }
