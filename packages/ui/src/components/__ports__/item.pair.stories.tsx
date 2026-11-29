import type { Meta, StoryObj } from '@storybook/react'
import { Inbox } from 'lucide-react'

import { Island } from '../../effect-ui/Island'
import { Button } from '../button'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemSeparator, ItemTitle } from '../item'
import { ItemPairDemo } from './item.pair.ui'

const meta = { title: 'Ports/Item', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const variants = ['default', 'destructive', 'outline', 'secondary', 'ghost', 'muted'] as const

export const ReactAll: Story = {
  render: () => (
    <div className="flex w-[420px] flex-col gap-4 p-4">
      <ItemGroup>
        {variants.flatMap((variant) => [
          <Item key={variant} variant={variant}>
            <ItemMedia variant="icon">
              <Inbox />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>{variant}</ItemTitle>
              <ItemDescription>A description of the item.</ItemDescription>
            </ItemContent>
            <ItemActions>
              <Button size="sm" variant="outline">
                Open
              </Button>
            </ItemActions>
          </Item>,
          <ItemSeparator key={`${variant}-separator`} />,
        ])}
      </ItemGroup>
      <Item size="sm" asChild>
        <a href="#">
          <ItemContent>
            <ItemTitle>As link</ItemTitle>
          </ItemContent>
        </a>
      </Item>
      <Item size="lg">
        <ItemMedia variant="image">
          <img src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" alt="" />
        </ItemMedia>
      </Item>
    </div>
  ),
}

export const PortAll: Story = { render: () => <Island component={ItemPairDemo} props={{}} /> }
