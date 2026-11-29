import type { Meta, StoryObj } from '@storybook/react-vite'

import { Command } from '../Command'
import { ReactCommand } from './ReactCommand.reference'

const meta = {
	title: 'Ports/OnboardingCommand',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="w-[520px] max-w-full p-4">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const SHORT = 'claude auth login'
const LONG = 'curl -fsSL https://claude.ai/install.sh | bash && export PATH="$HOME/.local/bin:$PATH" && claude --version'

export const ReactShort: Story = { render: () => <ReactCommand>{SHORT}</ReactCommand> }
export const PortShort: Story = { render: () => <Command>{SHORT}</Command> }

export const ReactLong: Story = { render: () => <ReactCommand>{LONG}</ReactCommand> }
export const PortLong: Story = { render: () => <Command>{LONG}</Command> }
