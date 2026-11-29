import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ReactNode } from 'react'

import { TerminalPanel } from '../TerminalPanel'
import { ReactTerminalPanel } from './ReactTerminalPanel.reference'

const noop = () => {}

// The panel sits at the bottom of a column, as in the task page.
function Column({ children }: { children: ReactNode }) {
	return (
		<div className="flex h-[560px] w-[640px] flex-col">
			<div className="min-h-0 flex-1 bg-muted/20 p-2 text-xs">Conversation</div>
			<div className="shrink-0">{children}</div>
		</div>
	)
}

const meta = {
	title: 'Ports/TerminalPanel',
	parameters: { layout: 'padded' },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const ReactOpen: Story = {
	render: () => (
		<Column>
			<ReactTerminalPanel storageKey="pair-open" workingDirectory="/tmp" isOpen onClose={noop} onOpen={noop} />
		</Column>
	),
}
export const PortOpen: Story = {
	render: () => (
		<Column>
			<TerminalPanel storageKey="pair-open" workingDirectory="/tmp" isOpen onClose={noop} onOpen={noop} />
		</Column>
	),
}

export const ReactClosed: Story = {
	render: () => (
		<Column>
			<ReactTerminalPanel
				storageKey="pair-closed"
				workingDirectory="/tmp"
				isOpen={false}
				onClose={noop}
				onOpen={noop}
			/>
		</Column>
	),
}
export const PortClosed: Story = {
	render: () => (
		<Column>
			<TerminalPanel
				storageKey="pair-closed"
				workingDirectory="/tmp"
				isOpen={false}
				onClose={noop}
				onOpen={noop}
			/>
		</Column>
	),
}

export const ReactFillHeight: Story = {
	render: () => (
		<div className="flex h-[480px] w-[640px] flex-col">
			<ReactTerminalPanel
				storageKey="pair-fill"
				workingDirectory="/tmp"
				fillHeight
				isOpen
				onClose={noop}
				onOpen={noop}
			/>
		</div>
	),
}
export const PortFillHeight: Story = {
	render: () => (
		<div className="flex h-[480px] w-[640px] flex-col">
			<TerminalPanel
				storageKey="pair-fill"
				workingDirectory="/tmp"
				fillHeight
				isOpen
				onClose={noop}
				onOpen={noop}
			/>
		</div>
	),
}

export const ReactEmbedded: Story = {
	render: () => (
		<div className="w-[640px]">
			<ReactTerminalPanel
				storageKey="pair-embedded"
				workingDirectory="/tmp"
				embedded
				fillHeight={false}
				isOpen
				onClose={noop}
				onOpen={noop}
			/>
		</div>
	),
}
export const PortEmbedded: Story = {
	render: () => (
		<div className="w-[640px]">
			<TerminalPanel
				storageKey="pair-embedded"
				workingDirectory="/tmp"
				embedded
				fillHeight={false}
				isOpen
				onClose={noop}
				onOpen={noop}
			/>
		</div>
	),
}
