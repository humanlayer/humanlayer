import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { LauncherSuggestionChipsWired } from '../chips/LauncherSuggestionChipsWired'
import { LauncherSuggestionChipsWired as LauncherSuggestionChipsWiredPort } from '../chips/LauncherSuggestionChipsWired.ui'

const meta = {
	title: 'Ports/LauncherWiredChips',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="w-[560px] max-w-full p-4">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const ReactChips: Story = { render: () => <LauncherSuggestionChipsWired /> }
export const PortChips: Story = {
	render: () => <Island component={LauncherSuggestionChipsWiredPort} props={{}} />,
}
export const ReactChipsDisabled: Story = { render: () => <LauncherSuggestionChipsWired disabled /> }
export const PortChipsDisabled: Story = {
	render: () => <Island component={LauncherSuggestionChipsWiredPort} props={{ disabled: true }} />,
}
