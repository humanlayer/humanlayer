import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { MobileSessionRow } from '../MobileSessionRow'
import { MobileTaskRow } from '../MobileTaskRow'
import { SESSION_ROWS, TASK_ROWS } from './mobile-rows.pair.config'
import { MobileSessionRowsPairDemo, MobileTaskRowsPairDemo } from './mobile-rows.pair.ui'

const meta = {
	title: 'Ports/MobileRows',
	parameters: { layout: 'fullscreen', viewport: { defaultViewport: 'mobile1' } },
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

export const ReactSessionRows: Story = {
	render: () => (
		<div className="bg-background">
			{SESSION_ROWS.map((row, index) => (
				<MobileSessionRow key={index} sessionId={`session-${index}`} {...row} onClick={noop} />
			))}
		</div>
	),
}
export const PortSessionRows: Story = { render: () => <Island component={MobileSessionRowsPairDemo} props={{}} /> }

export const ReactTaskRows: Story = {
	render: () => (
		<div className="bg-background">
			{TASK_ROWS.map((row, index) => (
				<MobileTaskRow key={index} taskId={`task-${index}`} {...row} onClick={noop} />
			))}
		</div>
	),
}
export const PortTaskRows: Story = { render: () => <Island component={MobileTaskRowsPairDemo} props={{}} /> }
