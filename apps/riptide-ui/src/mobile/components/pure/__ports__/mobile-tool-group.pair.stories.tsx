import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'

import { MobileToolGroup } from '../MobileToolGroup'
import { type ToolGroupCaseName, toolGroupCase } from './mobile-tool-group.pair.config'
import { MobileToolGroupPairDemo } from './mobile-tool-group.pair.ui'

const meta = {
	title: 'Ports/MobileToolGroup',
	parameters: { layout: 'fullscreen', viewport: { defaultViewport: 'mobile1' } },
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

function ReactGroup({ name }: { name: ToolGroupCaseName }) {
	const config = toolGroupCase(name)
	const [toggledGroup, setToggledGroup] = useState(false)
	const [expandedEventIds, setExpandedEventIds] = useState<Set<string>>(new Set())
	return (
		<MobileToolGroup
			events={config.events}
			collapsed={toggledGroup ? !config.collapsed : config.collapsed}
			onToggleCollapsed={() => setToggledGroup((value) => !value)}
			expandedEventIds={expandedEventIds}
			onToggleExpand={(id) =>
				setExpandedEventIds((previous) => {
					const next = new Set(previous)
					if (next.has(id)) next.delete(id)
					else next.add(id)
					return next
				})
			}
			approvalActionsHidden={config.approvalActionsHidden}
			approvingApprovalId={config.approvingApprovalId}
			denyingApprovalId={config.denyingApprovalId}
			onApprove={noop}
			onDeny={noop}
			onApproveWithSuggestions={noop}
			onCancelDeny={noop}
		/>
	)
}

const port = (name: ToolGroupCaseName): Story => ({
	render: () => <Island component={MobileToolGroupPairDemo} props={{ name }} />,
})
const react = (name: ToolGroupCaseName): Story => ({ render: () => <ReactGroup name={name} /> })

export const ReactExpanded: Story = react('expanded')
export const PortExpanded: Story = port('expanded')
export const ReactCollapsed: Story = react('collapsed')
export const PortCollapsed: Story = port('collapsed')
export const ReactSingle: Story = react('single')
export const PortSingle: Story = port('single')
export const ReactPending: Story = react('pending')
export const PortPending: Story = port('pending')
export const ReactApproving: Story = react('approving')
export const PortApproving: Story = port('approving')
export const ReactHidden: Story = react('hidden')
export const PortHidden: Story = port('hidden')
