import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'

import { CreateProjectPrompt } from '../CreateProjectPrompt'
import { CreateProjectPrompt as ReactCreateProjectPrompt } from './CreateProjectPrompt.original'

// `React*` draws the original component (kept beside as `CreateProjectPrompt.original.tsx`); `Port*` draws the Island adapter.
const meta = {
	title: 'Ports/CreateProjectPrompt',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="w-64 pb-40">
				<Story />
			</div>
		),
	],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const ReactPrompt: Story = { render: () => <ReactCreateProjectPrompt onCreate={fn()} /> }
export const PortPrompt: Story = { render: () => <CreateProjectPrompt onCreate={fn()} /> }
