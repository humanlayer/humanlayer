import type { Meta, StoryObj } from '@storybook/react'
import { useLayoutEffect, useRef } from 'react'

import { ArtifactViewerDisplay } from '../../artifact-viewer-v2/viewer/ArtifactViewerDisplay'
import { Island } from '../../effect-ui/Island'
import type { JsonArtifactSearchHandle } from '../json-artifact/json-artifact-search'
import { scenarioOf, ViewerDisplayPairDemo, type ViewerDisplayVariant } from './artifact-viewer-display.pair.ui'

const meta = { title: 'Ports/ArtifactViewerDisplay', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const ReactDisplay = ({ variant }: { variant: ViewerDisplayVariant }) => {
  const scenario = scenarioOf(variant)
  const ref = useRef<JsonArtifactSearchHandle>(null)
  const structured = scenario.structuredSearch
  useLayoutEffect(() => {
    if (structured) {
      ref.current?.setQuery(structured.query)
      ref.current?.setActiveIndex(structured.activeIndex)
    }
  }, [structured])
  return (
    <div className="h-80 w-[32rem] overflow-auto bg-background text-foreground">
      <ArtifactViewerDisplay
        content={scenario.content}
        fileName={scenario.fileName}
        viewMode={scenario.viewMode}
        renderedMarkdown={<p className="p-4">Rendered markdown</p>}
        searchQuery={scenario.searchQuery}
        structuredSearchRef={ref}
      />
    </div>
  )
}

const PortDisplay = ({ variant }: { variant: ViewerDisplayVariant }) => (
  <Island component={ViewerDisplayPairDemo} props={{ variant }} islandKey={`display-${variant}`} />
)

export const ReactMarkdown: Story = { render: () => <ReactDisplay variant="markdown" /> }
export const PortMarkdown: Story = { render: () => <PortDisplay variant="markdown" /> }
export const ReactMarkdownRaw: Story = { render: () => <ReactDisplay variant="markdown-raw" /> }
export const PortMarkdownRaw: Story = { render: () => <PortDisplay variant="markdown-raw" /> }
export const ReactJson: Story = { render: () => <ReactDisplay variant="json" /> }
export const PortJson: Story = { render: () => <PortDisplay variant="json" /> }
export const ReactJsonl: Story = { render: () => <ReactDisplay variant="jsonl" /> }
export const PortJsonl: Story = { render: () => <PortDisplay variant="jsonl" /> }
export const ReactText: Story = { render: () => <ReactDisplay variant="text" /> }
export const PortText: Story = { render: () => <PortDisplay variant="text" /> }
export const ReactSearched: Story = { render: () => <ReactDisplay variant="searched" /> }
export const PortSearched: Story = { render: () => <PortDisplay variant="searched" /> }
export const ReactJsonSearched: Story = { render: () => <ReactDisplay variant="json-searched" /> }
export const PortJsonSearched: Story = { render: () => <PortDisplay variant="json-searched" /> }
