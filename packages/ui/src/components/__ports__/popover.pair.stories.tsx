import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { Button } from '../button'
import { Popover, PopoverContent, PopoverTrigger } from '../popover'
import { PopoverPairDemo } from './popover.pair.ui'

const meta = { title: 'Ports/Popover', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const ReactPopover = ({
  defaultOpen,
  align,
  side,
  wide,
}: {
  defaultOpen?: boolean
  align?: 'start' | 'center' | 'end'
  side?: 'top' | 'bottom' | 'left' | 'right'
  wide?: boolean
}) => (
  <Popover defaultOpen={defaultOpen}>
    <div className="p-40">
      <PopoverTrigger asChild>
        <Button variant="outline">Open popover</Button>
      </PopoverTrigger>
      <PopoverContent align={align} side={side} className={wide ? 'w-96' : undefined}>
        <p className="text-sm">Set the dimensions for the layer.</p>
      </PopoverContent>
    </div>
  </Popover>
)

export const ReactDefault: Story = { render: () => <ReactPopover /> }
export const PortDefault: Story = { render: () => <Island component={PopoverPairDemo} props={{}} /> }
export const ReactOpenStart: Story = { render: () => <ReactPopover defaultOpen align="start" wide /> }
export const PortOpenStart: Story = {
  render: () => <Island component={PopoverPairDemo} props={{ defaultOpen: true, align: 'start', wide: true }} />,
}
export const ReactOpenTop: Story = { render: () => <ReactPopover defaultOpen side="top" align="end" /> }
export const PortOpenTop: Story = {
  render: () => <Island component={PopoverPairDemo} props={{ defaultOpen: true, side: 'top', align: 'end' }} />,
}
