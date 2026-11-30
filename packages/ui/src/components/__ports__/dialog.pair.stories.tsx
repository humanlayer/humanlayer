import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { Button } from '../button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../dialog'
import { DialogOpenOnMountDemo, DialogPairDemo } from './dialog.pair.ui'

const meta = { title: 'Ports/Dialog', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const ReactDialog = ({ showCloseButton }: { showCloseButton?: boolean }) => (
  <Dialog>
    <div className="p-4">
      <DialogTrigger asChild>
        <Button variant="outline">Open dialog</Button>
      </DialogTrigger>
      <DialogContent showCloseButton={showCloseButton}>
        <DialogHeader>
          <DialogTitle>Edit profile</DialogTitle>
          <DialogDescription>Make changes to your profile here.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline">Cancel</Button>
        </DialogFooter>
      </DialogContent>
    </div>
  </Dialog>
)

export const ReactDefault: Story = { render: () => <ReactDialog /> }
export const PortDefault: Story = { render: () => <Island component={DialogPairDemo} props={{}} /> }
export const ReactNoClose: Story = { render: () => <ReactDialog showCloseButton={false} /> }
export const PortNoClose: Story = {
  render: () => <Island component={DialogPairDemo} props={{ showCloseButton: false }} />,
}

// Open from the start, closed with Escape: focus ends on <body>, and Tab then starts from the top of the document.
export const ReactOpenOnMount: Story = {
  render: () => (
    <Dialog defaultOpen>
      <div className="p-4">
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit profile</DialogTitle>
            <DialogDescription>Make changes to your profile here.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline">Cancel</Button>
          </DialogFooter>
        </DialogContent>
        <Button variant="outline" data-slot="page-trigger">
          Page button
        </Button>
        <Button variant="outline">Other button</Button>
      </div>
    </Dialog>
  ),
}
export const PortOpenOnMount: Story = { render: () => <Island component={DialogOpenOnMountDemo} props={{}} /> }
