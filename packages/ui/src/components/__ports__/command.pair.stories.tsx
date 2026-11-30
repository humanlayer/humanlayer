import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'

import { Island } from '../../effect-ui/Island'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '../command'
import { CommandPairDemo } from './command.pair.ui'

const meta = { title: 'Ports/Command', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const Body = () => (
  <>
    <CommandList>
      <CommandEmpty>No results found.</CommandEmpty>
      <CommandGroup heading="Suggestions">
        <CommandItem value="Calendar">Calendar</CommandItem>
        <CommandItem value="Search Emoji">Search Emoji</CommandItem>
        <CommandItem value="Calculator" disabled>
          Calculator
        </CommandItem>
      </CommandGroup>
      <CommandSeparator />
      <CommandGroup heading="Settings">
        <CommandItem value="Profile">
          Profile
          <CommandShortcut>⌘P</CommandShortcut>
        </CommandItem>
        <CommandItem value="Billing">
          Billing
          <CommandShortcut>⌘B</CommandShortcut>
        </CommandItem>
        <CommandItem value="Settings">
          Settings
          <CommandShortcut>⌘S</CommandShortcut>
        </CommandItem>
      </CommandGroup>
    </CommandList>
  </>
)

const ReactCommand = ({ search }: { search?: string }) => {
  const [text, setText] = useState(search ?? '')
  return (
    <Command className="w-80 rounded-md border">
      <CommandInput placeholder="Type a command or search..." value={text} onValueChange={setText} />
      <Body />
    </Command>
  )
}

export const ReactAll: Story = { render: () => <ReactCommand /> }
export const PortAll: Story = { render: () => <Island component={CommandPairDemo} props={{}} /> }
export const ReactSearch: Story = { render: () => <ReactCommand search="set" /> }
export const PortSearch: Story = { render: () => <Island component={CommandPairDemo} props={{ search: 'set' }} /> }
export const ReactNoMatch: Story = { render: () => <ReactCommand search="zzz" /> }
export const PortNoMatch: Story = { render: () => <Island component={CommandPairDemo} props={{ search: 'zzz' }} /> }
export const ReactDialog: Story = {
  render: () => (
    <CommandDialog open onOpenChange={() => {}}>
      <CommandInput placeholder="Type a command or search..." />
      <Body />
    </CommandDialog>
  ),
}
export const PortDialog: Story = { render: () => <Island component={CommandPairDemo} props={{ dialog: true }} /> }

const ReactDialogSearchDemo = () => {
  const [text, setText] = useState('set')
  return (
    <CommandDialog open onOpenChange={() => {}}>
      <CommandInput placeholder="Type a command or search..." value={text} onValueChange={setText} />
      <Body />
    </CommandDialog>
  )
}
// A palette opened with a prefilled search: the text arrives selected.
export const ReactDialogSearch: Story = { render: () => <ReactDialogSearchDemo /> }
export const PortDialogSearch: Story = {
  render: () => <Island component={CommandPairDemo} props={{ dialog: true, search: 'set' }} />,
}
