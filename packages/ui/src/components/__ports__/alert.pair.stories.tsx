import type { Meta, StoryObj } from '@storybook/react'
import { Island } from '../../effect-ui/Island'
import { Alert, AlertDescription, AlertTitle } from '../alert'
import { AlertDemo } from './alert.pair.ui'

const meta = {
  title: 'Ports/Alert',
  parameters: { layout: 'centered' },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const ReactDefault: Story = {
  render: () => (
    <div className="flex w-96 flex-col gap-4">
      <Alert>
        <AlertTitle>Default</AlertTitle>
        <AlertDescription>Default description</AlertDescription>
      </Alert>
      <Alert variant="destructive">
        <AlertTitle>Destructive</AlertTitle>
        <AlertDescription>Destructive description</AlertDescription>
      </Alert>
      <Alert variant="warning">
        <AlertTitle>Warning</AlertTitle>
        <AlertDescription>Warning description</AlertDescription>
      </Alert>
    </div>
  ),
}

export const PortDefault: Story = {
  render: () => <Island component={AlertDemo} props={{}} />,
}
