import type { Meta, StoryObj } from '@storybook/react'
import { Island } from '../../effect-ui/Island'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../card'
import { CardDemo } from './card.pair.ui'

const meta = {
  title: 'Ports/Card',
  parameters: { layout: 'centered' },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const ReactDefault: Story = {
  render: () => (
    <Card className="w-96">
      <CardHeader>
        <CardTitle>Title</CardTitle>
        <CardDescription>Description text</CardDescription>
        <CardAction>Act</CardAction>
      </CardHeader>
      <CardContent>Content</CardContent>
      <CardFooter>Footer</CardFooter>
    </Card>
  ),
}

export const PortDefault: Story = {
  render: () => <Island component={CardDemo} props={{}} />,
}
