import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'

import { MobileMessageRow } from '../MobileMessageRow'
import { type MessageRowCaseName, messageRowCase } from './mobile-message-row.pair.config'
import { MobileMessageRowPairDemo } from './mobile-message-row.pair.ui'

const meta = {
	title: 'Ports/MobileMessageRow',
	parameters: { layout: 'fullscreen', viewport: { defaultViewport: 'mobile1' } },
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

function ReactRow({ name }: { name: MessageRowCaseName }) {
	const config = messageRowCase(name)
	const [toggled, setToggled] = useState(false)
	return (
		<MobileMessageRow
			event={config.event}
			toolResult={config.toolResult}
			isExpanded={toggled ? !config.expanded : config.expanded}
			showSenderName={config.showSenderName}
			approvalActionsHidden={config.approvalActionsHidden}
			isApproving={config.isApproving}
			isDenying={config.isDenying}
			onToggleExpand={() => setToggled((value) => !value)}
			onApprove={noop}
			onDeny={noop}
			onApproveWithSuggestions={noop}
			onCancelDeny={noop}
		/>
	)
}

const port = (name: MessageRowCaseName): Story => ({
	render: () => <Island component={MobileMessageRowPairDemo} props={{ name }} />,
})
const react = (name: MessageRowCaseName): Story => ({ render: () => <ReactRow name={name} /> })

export const ReactUser: Story = react('user')
export const PortUser: Story = port('user')
export const ReactUserWithSender: Story = react('userWithSender')
export const PortUserWithSender: Story = port('userWithSender')
export const ReactAssistant: Story = react('assistant')
export const PortAssistant: Story = port('assistant')
export const ReactThinkingCollapsed: Story = react('thinkingCollapsed')
export const PortThinkingCollapsed: Story = port('thinkingCollapsed')
export const ReactThinkingExpanded: Story = react('thinkingExpanded')
export const PortThinkingExpanded: Story = port('thinkingExpanded')
export const ReactBashCollapsed: Story = react('bashCollapsed')
export const PortBashCollapsed: Story = port('bashCollapsed')
export const ReactBashExpanded: Story = react('bashExpanded')
export const PortBashExpanded: Story = port('bashExpanded')
export const ReactReadExpanded: Story = react('readExpanded')
export const PortReadExpanded: Story = port('readExpanded')
export const ReactGrepCollapsed: Story = react('grepCollapsed')
export const PortGrepCollapsed: Story = port('grepCollapsed')
export const ReactMcpExpanded: Story = react('mcpExpanded')
export const PortMcpExpanded: Story = port('mcpExpanded')
export const ReactUnknownToolExpanded: Story = react('unknownToolExpanded')
export const PortUnknownToolExpanded: Story = port('unknownToolExpanded')
export const ReactPendingCollapsed: Story = react('pendingCollapsed')
export const PortPendingCollapsed: Story = port('pendingCollapsed')
export const ReactPendingExpanded: Story = react('pendingExpanded')
export const PortPendingExpanded: Story = port('pendingExpanded')
export const ReactPendingApproving: Story = react('pendingApproving')
export const PortPendingApproving: Story = port('pendingApproving')
export const ReactPendingDenying: Story = react('pendingDenying')
export const PortPendingDenying: Story = port('pendingDenying')
export const ReactPendingSuggestions: Story = react('pendingSuggestions')
export const PortPendingSuggestions: Story = port('pendingSuggestions')
export const ReactPendingHidden: Story = react('pendingHidden')
export const PortPendingHidden: Story = port('pendingHidden')
