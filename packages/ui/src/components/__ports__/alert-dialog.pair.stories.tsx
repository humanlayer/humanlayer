import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '../alert-dialog'
import { Button } from '../button'
import { AlertDialogPairDemo } from './alert-dialog.pair.ui'

const meta = { title: 'Ports/AlertDialog', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const ReactDemo = ({ defaultOpen }: { defaultOpen?: boolean }) => (
  <AlertDialog defaultOpen={defaultOpen}>
    <div className="p-4">
      <AlertDialogTrigger asChild>
        <Button variant="outline">Delete draft</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
          <AlertDialogDescription>
            This action cannot be undone. This will permanently delete the draft.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction>Continue</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </div>
  </AlertDialog>
)

export const ReactClosed: Story = { render: () => <ReactDemo /> }
export const PortClosed: Story = { render: () => <Island component={AlertDialogPairDemo} props={{}} /> }
export const ReactOpen: Story = { render: () => <ReactDemo defaultOpen /> }
export const PortOpen: Story = {
  render: () => <Island component={AlertDialogPairDemo} props={{ defaultOpen: true }} />,
}
