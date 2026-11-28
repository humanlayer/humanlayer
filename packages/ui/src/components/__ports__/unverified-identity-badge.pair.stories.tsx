import type { Meta, StoryObj } from '@storybook/react'

import { UnverifiedIdentityBadge } from '../../artifact-viewer-v2/comments/UnverifiedIdentityBadge'
import { Island } from '../../effect-ui/Island'
import { UnverifiedBadgePairDemo } from './artifact-comments-rest.pair.ui'

const meta = { title: 'Ports/UnverifiedIdentityBadge', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const ReactStatic: Story = {
	render: () => (
		<div className="p-4">
			<UnverifiedIdentityBadge />
		</div>
	),
}
export const PortStatic: Story = {
	render: () => <Island component={UnverifiedBadgePairDemo} props={{ inspectable: false }} />,
}

export const ReactInspectable: Story = {
	render: () => (
		<div className="p-4">
			<UnverifiedIdentityBadge onInspect={() => {}} />
		</div>
	),
}
export const PortInspectable: Story = {
	render: () => <Island component={UnverifiedBadgePairDemo} props={{ inspectable: true }} />,
}
