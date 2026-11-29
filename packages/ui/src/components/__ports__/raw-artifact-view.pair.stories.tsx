import type { Meta, StoryObj } from '@storybook/react'

import { RawArtifactView } from '../../artifact-viewer-v2/viewer/RawArtifactView'
import { Island } from '../../effect-ui/Island'
import { RawArtifactViewPairDemo } from './raw-artifact-view.pair.ui'

const meta = { title: 'Ports/RawArtifactView', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const Frame = ({ children }: { children: React.ReactNode }) => (
  <div className="relative min-h-40 w-full max-w-3xl overflow-auto border border-border bg-background">{children}</div>
)

const frontmatter = '---\ntitle: Raw source\ntags: [review, v2]\n---\n\n# Review\n\nSource stays unchanged.\n'
const search = '# Search source\n\nmatch once\nmatch twice on the same line: match\n\nLast match.\n'

export const ReactFrontmatter: Story = {
  render: () => (
    <Frame>
      <RawArtifactView fileName="review.md" content={frontmatter} />
    </Frame>
  ),
}
export const PortFrontmatter: Story = {
  render: () => (
    <Frame>
      <Island component={RawArtifactViewPairDemo} props={{ fileName: 'review.md', content: frontmatter }} />
    </Frame>
  ),
}

export const ReactNoFileName: Story = {
  render: () => (
    <Frame>
      <RawArtifactView className="border-t" content={frontmatter} />
    </Frame>
  ),
}
export const PortNoFileName: Story = {
  render: () => (
    <Frame>
      <Island component={RawArtifactViewPairDemo} props={{ class: 'border-t', content: frontmatter }} />
    </Frame>
  ),
}

export const ReactSearch: Story = {
  render: () => (
    <Frame>
      <RawArtifactView
        fileName="search.md"
        content={search}
        searchQuery="match"
        searchCurrentMatch={{ line: 4, occurrence: 1, charIndex: 36 }}
      />
    </Frame>
  ),
}
export const PortSearch: Story = {
  render: () => (
    <Frame>
      <Island
        component={RawArtifactViewPairDemo}
        props={{
          fileName: 'search.md',
          content: search,
          searchQuery: 'match',
          searchCurrentMatch: { line: 4, occurrence: 1, charIndex: 36 },
        }}
      />
    </Frame>
  ),
}

export const ReactEmpty: Story = {
  render: () => (
    <Frame>
      <RawArtifactView fileName="empty.md" content="" />
    </Frame>
  ),
}
export const PortEmpty: Story = {
  render: () => (
    <Frame>
      <Island component={RawArtifactViewPairDemo} props={{ fileName: 'empty.md', content: '' }} />
    </Frame>
  ),
}
