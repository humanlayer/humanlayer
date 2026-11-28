import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { Button } from '../button'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from '../sheet'
import { SheetPairDemo } from './sheet.pair.ui'

const meta = { title: 'Ports/Sheet', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const ReactSheet = ({ side }: { side?: 'top' | 'right' | 'bottom' | 'left' }) => (
  <Sheet>
    <div className="p-4">
      <SheetTrigger asChild>
        <Button variant="outline">Open sheet</Button>
      </SheetTrigger>
      <SheetContent side={side}>
        <SheetHeader>
          <SheetTitle>Edit profile</SheetTitle>
          <SheetDescription>Make changes to your profile here.</SheetDescription>
        </SheetHeader>
        <SheetFooter>
          <Button variant="outline">Cancel</Button>
        </SheetFooter>
      </SheetContent>
    </div>
  </Sheet>
)

export const ReactRight: Story = { render: () => <ReactSheet /> }
export const PortRight: Story = { render: () => <Island component={SheetPairDemo} props={{}} /> }
export const ReactLeft: Story = { render: () => <ReactSheet side="left" /> }
export const PortLeft: Story = { render: () => <Island component={SheetPairDemo} props={{ side: 'left' }} /> }
export const ReactBottom: Story = { render: () => <ReactSheet side="bottom" /> }
export const PortBottom: Story = { render: () => <Island component={SheetPairDemo} props={{ side: 'bottom' }} /> }
