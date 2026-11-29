import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { LauncherPrompt } from '../prompt/LauncherPrompt'
import { LauncherPrompt as LauncherPromptPort } from '../prompt/LauncherPrompt.ui'

const meta = {
	title: 'Ports/LauncherPrompt',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="w-[720px] max-w-full bg-foreground/10 p-4">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const text = {
	type: 'doc',
	content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Fix the flaky login test in the launcher' }] }],
} as const

export const ReactEmpty: Story = {
	render: () => <LauncherPrompt prompt={null} onPromptChange={noop} onPromptBlur={noop} />,
}
export const PortEmpty: Story = {
	render: () => <Island component={LauncherPromptPort} props={{ prompt: null }} />,
}

export const ReactWithText: Story = {
	render: () => <LauncherPrompt prompt={text} onPromptChange={noop} onPromptBlur={noop} />,
}
export const PortWithText: Story = {
	render: () => <Island component={LauncherPromptPort} props={{ prompt: text }} />,
}

export const ReactDisabled: Story = {
	render: () => <LauncherPrompt prompt={text} disabled onPromptChange={noop} onPromptBlur={noop} />,
}
export const PortDisabled: Story = {
	render: () => <Island component={LauncherPromptPort} props={{ prompt: text, disabled: true }} />,
}
