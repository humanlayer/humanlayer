import type { Meta, StoryObj } from '@storybook/react'
import { userEvent, within } from 'storybook/test'

import { Island } from '../../effect-ui/Island'
import { ArtifactSearchBar } from '../artifact-search-bar'
import { ArtifactSearchBarPairDemo } from './artifact-search-bar.pair.ui'

const meta = { title: 'Ports/ArtifactSearchBar', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const ReactBar = ({ query, totalMatches, currentIndex }: { query: string; totalMatches: number; currentIndex: number }) => (
  <div className="p-8">
    <ArtifactSearchBar
      query={query}
      totalMatches={totalMatches}
      currentIndex={currentIndex}
      onQueryChange={noop}
      onNext={noop}
      onPrev={noop}
      onClose={noop}
    />
  </div>
)

const PortBar = (props: { query: string; totalMatches: number; currentIndex: number }) => (
  <div className="p-8">
    <Island component={ArtifactSearchBarPairDemo} props={props} />
  </div>
)

const focusInput = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  const canvas = within(canvasElement)
  await userEvent.click(await canvas.findByRole('textbox'))
}

export const ReactEmpty: Story = { render: () => <ReactBar query="" totalMatches={0} currentIndex={0} /> }
export const PortEmpty: Story = { render: () => <PortBar query="" totalMatches={0} currentIndex={0} /> }

export const ReactMatches: Story = { render: () => <ReactBar query="render" totalMatches={5} currentIndex={1} /> }
export const PortMatches: Story = { render: () => <PortBar query="render" totalMatches={5} currentIndex={1} /> }

export const ReactNoMatches: Story = { render: () => <ReactBar query="zzz" totalMatches={0} currentIndex={0} /> }
export const PortNoMatches: Story = { render: () => <PortBar query="zzz" totalMatches={0} currentIndex={0} /> }

export const ReactSingleMatch: Story = { render: () => <ReactBar query="render" totalMatches={1} currentIndex={0} /> }
export const PortSingleMatch: Story = { render: () => <PortBar query="render" totalMatches={1} currentIndex={0} /> }

export const ReactFocused: Story = {
  render: () => <ReactBar query="render" totalMatches={5} currentIndex={1} />,
  play: focusInput,
}
export const PortFocused: Story = {
  render: () => <PortBar query="render" totalMatches={5} currentIndex={1} />,
  play: focusInput,
}
