import type { Meta, StoryObj } from '@storybook/react'
import { useLayoutEffect, useRef } from 'react'

import { Island } from '../../effect-ui/Island'
import { JsonArtifactView } from '../json-artifact/json-artifact-view'
import type { JsonArtifactSearchHandle } from '../json-artifact/json-artifact-search'
import { JsonArtifactViewPairDemo } from './json-artifact-view.pair.ui'

const meta = { title: 'Ports/JsonArtifactView', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const Frame = ({ children }: { children: React.ReactNode }) => (
  <div className="h-96 bg-background p-6 text-foreground">{children}</div>
)

// The React view takes its search through a ref handle: this drives it the way the viewer's search does.
const SearchedReactView = ({ content, query, activeIndex }: { content: string; query: string; activeIndex: number }) => {
  const ref = useRef<JsonArtifactSearchHandle>(null)
  useLayoutEffect(() => {
    ref.current?.setQuery(query)
    ref.current?.setActiveIndex(activeIndex)
  }, [query, activeIndex])
  return <JsonArtifactView ref={ref} content={content} />
}

const object = JSON.stringify({ service: 'riptide', healthy: true, ports: [3000, 5174], owner: null }, null, 2)
const array = JSON.stringify(
  [
    { id: 1, state: 'ready' },
    { id: 2, state: 'running' },
  ],
  null,
  2,
)
const jsonl = '{"event":"started","id":1}\n{"event":"finished","id":1}\n\nnot json\n'

export const ReactObject: Story = {
  render: () => (
    <Frame>
      <JsonArtifactView content={object} />
    </Frame>
  ),
}
export const PortObject: Story = {
  render: () => (
    <Frame>
      <Island component={JsonArtifactViewPairDemo} props={{ content: object }} />
    </Frame>
  ),
}

export const ReactArray: Story = {
  render: () => (
    <Frame>
      <JsonArtifactView content={array} />
    </Frame>
  ),
}
export const PortArray: Story = {
  render: () => (
    <Frame>
      <Island component={JsonArtifactViewPairDemo} props={{ content: array }} />
    </Frame>
  ),
}

export const ReactJsonl: Story = {
  render: () => (
    <Frame>
      <JsonArtifactView content={jsonl} kind="jsonl" />
    </Frame>
  ),
}
export const PortJsonl: Story = {
  render: () => (
    <Frame>
      <Island component={JsonArtifactViewPairDemo} props={{ content: jsonl, kind: 'jsonl' }} />
    </Frame>
  ),
}

export const ReactInvalid: Story = {
  render: () => (
    <Frame>
      <JsonArtifactView content={'{ "status": ready }\n'} />
    </Frame>
  ),
}
export const PortInvalid: Story = {
  render: () => (
    <Frame>
      <Island component={JsonArtifactViewPairDemo} props={{ content: '{ "status": ready }\n' }} />
    </Frame>
  ),
}

export const ReactSearch: Story = {
  render: () => (
    <Frame>
      <SearchedReactView content={object} query="ri" activeIndex={0} />
    </Frame>
  ),
}
export const PortSearch: Story = {
  render: () => (
    <Frame>
      <Island component={JsonArtifactViewPairDemo} props={{ content: object, query: 'ri', activeIndex: 0 }} />
    </Frame>
  ),
}
