import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'

import { Island } from '../../effect-ui/Island'
import { Button } from '../button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../dropdown-menu'
import { DropdownMenuDemo, DropdownMenuEndEdgeDemo } from './dropdown-menu.pair.ui'

const meta: Meta = {
  title: 'Ports/DropdownMenu',
  parameters: { layout: 'centered' },
}
export default meta
type Story = StoryObj

function ReactDemo({ open, sub = 'closed' }: { open?: boolean; sub?: 'none' | 'closed' | 'open' }) {
  const [wrap, setWrap] = useState(true)
  const [theme, setTheme] = useState('dark')
  return (
    <div className="p-8">
      <DropdownMenu open={open}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">Open</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel>My account</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem>
              Profile
              <DropdownMenuShortcut>⇧P</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem>Settings</DropdownMenuItem>
            <DropdownMenuItem disabled>Billing</DropdownMenuItem>
            <DropdownMenuItem inset>Inset item</DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem checked={wrap} onCheckedChange={setWrap}>
            Wrap lines
          </DropdownMenuCheckboxItem>
          <DropdownMenuSeparator />
          <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
            <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          {sub !== 'none' && (
          <DropdownMenuSub open={sub === 'open' ? true : undefined}>
            <DropdownMenuSubTrigger>Share</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem>Email</DropdownMenuItem>
              <DropdownMenuItem>Message</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          )}
          <DropdownMenuItem variant="destructive">Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export const ReactClosed: Story = { render: () => <ReactDemo /> }
export const PortClosed: Story = { render: () => <Island component={DropdownMenuDemo} props={{}} /> }
export const ReactOpen: Story = { render: () => <ReactDemo open sub="none" /> }
export const PortOpen: Story = { render: () => <Island component={DropdownMenuDemo} props={{ open: true, sub: 'none' }} /> }
export const ReactSubOpen: Story = { render: () => <ReactDemo open sub="open" /> }
export const PortSubOpen: Story = { render: () => <Island component={DropdownMenuDemo} props={{ open: true, sub: 'open' }} /> }

function ReactEndEdgeDemo() {
  return (
    <div className="p-4">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">Send</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem>Send all comments to the agent</DropdownMenuItem>
          <DropdownMenuItem>Send all comments to the agent and resolve</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

// `align="end"` with no room to the left: the menu keeps its alignment and slides into the viewport.
export const ReactEndEdge: Story = { parameters: { layout: 'fullscreen' }, render: () => <ReactEndEdgeDemo /> }
export const PortEndEdge: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <Island component={DropdownMenuEndEdgeDemo} props={{}} />,
}
