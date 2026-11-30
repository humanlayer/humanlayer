import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from '@storybook/test'
import { useState } from 'react'

import type { SidebarTab } from '../sidebar-tabs'
import { SidebarWidget } from '../SidebarWidget'
import { MOCK_EVENTS, MOCK_TODOS } from './sidebar-widget.fixtures'
import { SidebarWidgetPairDemo } from './sidebar-widget.pair.ui'

const meta = {
	title: 'Ports/SidebarWidget',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="h-[600px] w-[320px]">
				<Story />
			</div>
		),
	],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

interface Variant {
	readonly initialTab: SidebarTab
	readonly showTodos: boolean
	readonly tipPhase?: string
	readonly githubFailingChecks?: number
	readonly isRunning: boolean
}

const ReactSidebar = ({ initialTab, showTodos, tipPhase, githubFailingChecks, isRunning }: Variant) => {
	const [activeTab, setActiveTab] = useState<SidebarTab>(initialTab)
	return (
	<SidebarWidget
		activeTab={activeTab}
		onTabChange={setActiveTab}
		events={showTodos || tipPhase !== undefined ? MOCK_EVENTS : []}
		focusedEventId={null}
		isRunning={isRunning}
		todos={showTodos ? MOCK_TODOS : []}
		artifacts={[]}
		workspaceState={null}
		workflowSessions={[]}
		workflowPhases={[]}
		tipPhase={tipPhase}
		githubTab={githubFailingChecks === undefined ? undefined : { failingCheckCount: githubFailingChecks, attention: null }}
		hideShareableLinkOption={false}
		scratchPadStorageKey="storybook-sidebar-scratch-pad"
		scratchPadEnabled
		onScratchPadCycleBackward={fn()}
		onScratchPadCycleForward={fn()}
		className="w-full h-full"
	/>
	)
}

const minimap: Variant = { initialTab: 'minimap', showTodos: true, isRunning: false }
const running: Variant = { ...minimap, isRunning: true }
const todos: Variant = { ...minimap, initialTab: 'todos' }
const tips: Variant = { ...minimap, initialTab: 'tips', showTodos: false, tipPhase: 'research' }
const scratchPad: Variant = { ...minimap, initialTab: 'scratch-pad' }
const github: Variant = { ...minimap, githubFailingChecks: 2 }

export const ReactMinimap: Story = { render: () => <ReactSidebar {...minimap} /> }
export const PortMinimap: Story = { render: () => <Island component={SidebarWidgetPairDemo} props={minimap} /> }
export const ReactRunning: Story = { render: () => <ReactSidebar {...running} /> }
export const PortRunning: Story = { render: () => <Island component={SidebarWidgetPairDemo} props={running} /> }
export const ReactTodos: Story = { render: () => <ReactSidebar {...todos} /> }
export const PortTodos: Story = { render: () => <Island component={SidebarWidgetPairDemo} props={todos} /> }
export const ReactTips: Story = { render: () => <ReactSidebar {...tips} /> }
export const PortTips: Story = { render: () => <Island component={SidebarWidgetPairDemo} props={tips} /> }
export const ReactScratchPad: Story = { render: () => <ReactSidebar {...scratchPad} /> }
export const PortScratchPad: Story = { render: () => <Island component={SidebarWidgetPairDemo} props={scratchPad} /> }
export const ReactGithubBadge: Story = { render: () => <ReactSidebar {...github} /> }
export const PortGithubBadge: Story = { render: () => <Island component={SidebarWidgetPairDemo} props={github} /> }
