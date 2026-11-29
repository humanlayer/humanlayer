import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react'
import type { ReactNode } from 'react'

import { Avatar, Byline } from '@/minimalist/components/Avatar'
import '@/minimalist/styles.css'

import { AvatarDemo, BROKEN_PICTURE, LOADED_PICTURE } from './avatar.pair.ui'

const meta = { title: 'Ports/Avatar', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const Frame = ({ children }: { children: ReactNode }) => (
	<div className="minimalist-ui" style={{ width: 480, height: 200, position: 'relative' }}>
		{children}
	</div>
)

export const ReactAvatars: Story = {
	render: () => (
		<Frame>
			<div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16 }}>
				<div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
					<Avatar name="Ada Lovelace" />
					<Avatar name="Ada Lovelace" src={LOADED_PICTURE} />
					<Avatar name="Grace Hopper" src={BROKEN_PICTURE} />
					<Avatar name="Alan Turing" size={32} />
					<Avatar name="Edsger Dijkstra" size={12} />
				</div>
				<div>
					<Byline name="Ada Lovelace" src={LOADED_PICTURE} agent={false} />
				</div>
				<div>
					<Byline name="Ada Lovelace" src={LOADED_PICTURE} agent />
				</div>
				<div>
					<Byline name="Grace Hopper" agent={false} size={24} />
				</div>
			</div>
		</Frame>
	),
}

export const PortAvatars: Story = {
	render: () => (
		<Frame>
			<Island component={AvatarDemo} props={{}} />
		</Frame>
	),
}
