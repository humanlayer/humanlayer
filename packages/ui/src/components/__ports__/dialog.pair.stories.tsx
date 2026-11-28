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
import { DialogPairDemo } from './dialog.pair.ui'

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
