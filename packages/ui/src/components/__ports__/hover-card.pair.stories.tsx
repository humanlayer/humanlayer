import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '../hover-card'
import { HoverCardPairDemo } from './hover-card.pair.ui'

const meta = { title: 'Ports/HoverCard', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const ReactHoverCard = ({ defaultOpen, side }: { defaultOpen?: boolean; side?: 'top' | 'bottom' | 'left' | 'right' }) => (
  <HoverCard defaultOpen={defaultOpen}>
    <div className="p-40">
      <HoverCardTrigger asChild>
        <a href="#" className="underline">
          @nextjs
        </a>
      </HoverCardTrigger>
      <HoverCardContent side={side}>
        <p className="text-sm">The React Framework, created and maintained by @vercel.</p>
      </HoverCardContent>
    </div>
  </HoverCard>
)

export const ReactDefault: Story = { render: () => <ReactHoverCard /> }
export const PortDefault: Story = { render: () => <Island component={HoverCardPairDemo} props={{}} /> }
export const ReactOpen: Story = { render: () => <ReactHoverCard defaultOpen /> }
export const PortOpen: Story = { render: () => <Island component={HoverCardPairDemo} props={{ defaultOpen: true }} /> }
export const ReactOpenTop: Story = { render: () => <ReactHoverCard defaultOpen side="top" /> }
export const PortOpenTop: Story = {
  render: () => <Island component={HoverCardPairDemo} props={{ defaultOpen: true, side: 'top' }} />,
}
