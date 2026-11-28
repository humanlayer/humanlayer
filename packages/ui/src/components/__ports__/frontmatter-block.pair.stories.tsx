import type { ReactNodeViewProps } from '@tiptap/react'
import type { Meta, StoryObj } from '@storybook/react'
import { userEvent, within } from 'storybook/test'

import { Island } from '../../effect-ui/Island'
import { FrontmatterBlock } from '../../markdown-viewer/FrontmatterNode'
import { FRONTMATTER_SAMPLE, FrontmatterBlockPairDemo } from './frontmatter-block.pair.ui'

const meta = { title: 'Ports/FrontmatterBlock', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

// SAFETY: the block only reads `node.attrs.data`.
const nodeProps = { node: { attrs: { data: FRONTMATTER_SAMPLE } } } as ReactNodeViewProps

const ReactBlock = () => (
  <div className="w-[480px] p-4">
    <FrontmatterBlock {...nodeProps} />
  </div>
)

const expand = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  await userEvent.click(await within(canvasElement).findByRole('button', { name: /frontmatter/ }))
}

export const ReactCollapsed: Story = { render: () => <ReactBlock /> }
export const PortCollapsed: Story = { render: () => <Island component={FrontmatterBlockPairDemo} props={{}} /> }

export const ReactExpanded: Story = { render: () => <ReactBlock />, play: expand }
export const PortExpanded: Story = {
  render: () => <Island component={FrontmatterBlockPairDemo} props={{}} />,
  play: expand,
}
