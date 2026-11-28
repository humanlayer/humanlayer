import type { Meta, StoryObj } from '@storybook/react'
import { Island } from '../../effect-ui/Island'
import { CommandToken } from '../command-token'
import { CommandTokenDemo } from './command-token.pair.ui'

const meta = {
  title: 'Ports/CommandToken',
  parameters: { layout: 'centered' },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const ReactDefault: Story = {
  render: () => (
    <p>
      Run <CommandToken>/clear</CommandToken> now
    </p>
  ),
}

export const PortDefault: Story = {
  render: () => <Island component={CommandTokenDemo} props={{}} />,
}
