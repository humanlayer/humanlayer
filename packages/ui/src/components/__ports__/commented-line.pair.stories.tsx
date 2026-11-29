import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { mockUsers } from '../__stories__/comment-fixtures'
import { CommentedLine } from '../commented-line'
import { CommentedLinePairDemo } from './commented-line.pair.ui'

const meta = { title: 'Ports/CommentedLine', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const Frame = ({ children }: { children: React.ReactNode }) => (
  <div className="w-full max-w-2xl font-mono text-sm">{children}</div>
)

const longText =
  'This is a longer paragraph of text that might wrap across multiple visual lines. In the rendered markdown view, we use a subtle left-border indicator instead of a full background highlight.'

const single = [mockUsers.user1]
const several = [mockUsers.user1, mockUsers.user2, mockUsers.user3]
const many = [mockUsers.user1, mockUsers.user2, mockUsers.user3, mockUsers.user4, mockUsers.user5]

export const ReactSingleAuthor: Story = {
  render: () => (
    <Frame>
      <CommentedLine commentAuthors={single}>
        <span className="px-4 block">const result = await fetchData()</span>
      </CommentedLine>
    </Frame>
  ),
}
export const PortSingleAuthor: Story = {
  render: () => <Island component={CommentedLinePairDemo} props={{ authors: single, text: 'const result = await fetchData()' }} />,
}
export const ReactMultipleAuthors: Story = {
  render: () => (
    <Frame>
      <CommentedLine commentAuthors={several}>
        <span className="px-4 block">export function processItems(items: Item[]) {'{'}</span>
      </CommentedLine>
    </Frame>
  ),
}
export const PortMultipleAuthors: Story = {
  render: () => (
    <Island component={CommentedLinePairDemo} props={{ authors: several, text: 'export function processItems(items: Item[]) {' }} />
  ),
}
export const ReactOverflow: Story = {
  render: () => (
    <Frame>
      <CommentedLine commentAuthors={many}>
        <span className="px-4 block">{'// TODO: handle edge cases here'}</span>
      </CommentedLine>
    </Frame>
  ),
}
export const PortOverflow: Story = {
  render: () => <Island component={CommentedLinePairDemo} props={{ authors: many, text: '// TODO: handle edge cases here' }} />,
}
export const ReactBlock: Story = {
  render: () => (
    <Frame>
      <CommentedLine commentAuthors={[mockUsers.user1, mockUsers.user2]} variant="block">
        <p className="px-4">{longText}</p>
      </CommentedLine>
    </Frame>
  ),
}
export const PortBlock: Story = {
  render: () => (
    <Island component={CommentedLinePairDemo} props={{ authors: [mockUsers.user1, mockUsers.user2], text: longText, variant: 'block' }} />
  ),
}
export const ReactMultiline: Story = {
  render: () => (
    <Frame>
      <CommentedLine commentAuthors={several} multiline>
        <span className="px-4 block">{longText}</span>
      </CommentedLine>
    </Frame>
  ),
}
export const PortMultiline: Story = {
  render: () => <Island component={CommentedLinePairDemo} props={{ authors: several, text: longText, multiline: true }} />,
}
export const ReactNoBadge: Story = {
  render: () => (
    <Frame>
      <CommentedLine commentAuthors={single} showBadge={false}>
        <span className="px-4 block">a continuation line</span>
      </CommentedLine>
    </Frame>
  ),
}
export const PortNoBadge: Story = {
  render: () => <Island component={CommentedLinePairDemo} props={{ authors: single, text: 'a continuation line', showBadge: false }} />,
}
