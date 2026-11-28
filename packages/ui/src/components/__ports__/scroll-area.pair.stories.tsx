import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { ScrollArea } from '../scroll-area'
import { SCROLL_AREA_PAIR_LINES, ScrollAreaPairDemo } from './scroll-area.pair.ui'

const meta = { title: 'Ports/ScrollArea', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

function ReactDemo() {
  return (
    <div className="flex items-start gap-6 p-4">
      <ScrollArea className="h-40 w-64 rounded-md border">
        <div className="p-4">
          <h4 className="mb-2 text-sm font-medium">Lines</h4>
          {SCROLL_AREA_PAIR_LINES.map((line) => (
            <div key={line} className="text-sm">
              {line}
            </div>
          ))}
        </div>
      </ScrollArea>
      <ScrollArea className="h-40 w-64 rounded-md border">
        <div className="w-full p-4 text-sm">Short content that does not overflow.</div>
      </ScrollArea>
    </div>
  )
}

export const ReactAll: Story = { render: () => <ReactDemo /> }

export const PortAll: Story = { render: () => <Island component={ScrollAreaPairDemo} props={{}} /> }
