import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { ArtifactRaw } from '../artifact-raw'
import { mockUsers } from '../__stories__/comment-fixtures'
import { ArtifactRawPairDemo } from './artifact-raw.pair.ui'

const meta = { title: 'Ports/ArtifactRaw', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const sampleCode = `function renderItem(item: Item) {
  const label = item.name.trim()
  if (!label) {
    return null
  }
  return render(label, item.count)
}

export function renderAll(items: Item[]) {
  return items.map(renderItem)
}
`

const commentedLines = () =>
  new Map([
    [1, [mockUsers.user1]],
    [2, [mockUsers.user1, mockUsers.user2]],
    [9, [mockUsers.user3]],
  ])

const Frame = ({ children }: { children: React.ReactNode }) => <div className="w-full max-w-3xl">{children}</div>

export const ReactPlain: Story = {
  render: () => (
    <Frame>
      <ArtifactRaw content={sampleCode} />
    </Frame>
  ),
}
export const PortPlain: Story = {
  render: () => (
    <Frame>
      <Island component={ArtifactRawPairDemo} props={{ content: sampleCode }} />
    </Frame>
  ),
}

export const ReactFileName: Story = {
  render: () => (
    <Frame>
      <ArtifactRaw content={sampleCode} fileName="utils.ts" className="border" />
    </Frame>
  ),
}
export const PortFileName: Story = {
  render: () => (
    <Frame>
      <Island component={ArtifactRawPairDemo} props={{ content: sampleCode, fileName: 'utils.ts', class: 'border' }} />
    </Frame>
  ),
}

export const ReactSearch: Story = {
  render: () => (
    <Frame>
      <ArtifactRaw
        content={sampleCode}
        fileName="utils.ts"
        searchQuery="render"
        searchCurrentMatch={{ line: 1, occurrence: 0, charIndex: 9 }}
      />
    </Frame>
  ),
}
export const PortSearch: Story = {
  render: () => (
    <Frame>
      <Island
        component={ArtifactRawPairDemo}
        props={{
          content: sampleCode,
          fileName: 'utils.ts',
          searchQuery: 'render',
          searchCurrentMatch: { line: 1, occurrence: 0, charIndex: 9 },
        }}
      />
    </Frame>
  ),
}

export const ReactSearchSecondMatchOnLine: Story = {
  render: () => (
    <Frame>
      <ArtifactRaw
        content={sampleCode}
        searchQuery="item"
        searchCurrentMatch={{ line: 6, occurrence: 1, charIndex: 22 }}
      />
    </Frame>
  ),
}
export const PortSearchSecondMatchOnLine: Story = {
  render: () => (
    <Frame>
      <Island
        component={ArtifactRawPairDemo}
        props={{
          content: sampleCode,
          searchQuery: 'item',
          searchCurrentMatch: { line: 6, occurrence: 1, charIndex: 22 },
        }}
      />
    </Frame>
  ),
}

export const ReactComments: Story = {
  render: () => (
    <Frame>
      <ArtifactRaw content={sampleCode} fileName="utils.ts" commentedLines={commentedLines()} />
    </Frame>
  ),
}
export const PortComments: Story = {
  render: () => (
    <Frame>
      <Island
        component={ArtifactRawPairDemo}
        props={{ content: sampleCode, fileName: 'utils.ts', commentedLines: commentedLines() }}
      />
    </Frame>
  ),
}

export const ReactCommentsAndSearch: Story = {
  render: () => (
    <Frame>
      <ArtifactRaw
        content={sampleCode}
        fileName="utils.ts"
        commentedLines={commentedLines()}
        searchQuery="render"
        searchCurrentMatch={{ line: 1, occurrence: 0, charIndex: 9 }}
        onLineClick={() => {}}
      />
    </Frame>
  ),
}
export const PortCommentsAndSearch: Story = {
  render: () => (
    <Frame>
      <Island
        component={ArtifactRawPairDemo}
        props={{
          content: sampleCode,
          fileName: 'utils.ts',
          commentedLines: commentedLines(),
          searchQuery: 'render',
          searchCurrentMatch: { line: 1, occurrence: 0, charIndex: 9 },
        }}
      />
    </Frame>
  ),
}

export const ReactBadgesHidden: Story = {
  render: () => (
    <Frame>
      <ArtifactRaw
        content={sampleCode}
        commentedLines={commentedLines()}
        showCommentBadges={false}
        searchQuery="item"
      />
    </Frame>
  ),
}
export const PortBadgesHidden: Story = {
  render: () => (
    <Frame>
      <Island
        component={ArtifactRawPairDemo}
        props={{ content: sampleCode, commentedLines: commentedLines(), showCommentBadges: false, searchQuery: 'item' }}
      />
    </Frame>
  ),
}
