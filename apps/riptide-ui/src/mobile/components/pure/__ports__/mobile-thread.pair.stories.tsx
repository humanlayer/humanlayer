import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'

import { MobileCommentThread } from '../MobileCommentThread'
import { MobileThinkingRow } from '../MobileThinkingRow'
import {
	REPLIES,
	ROOT_COMMENT,
	THINKING_EVENT,
	USER_LOOKUP,
	type ThinkingCaseName,
	type ThreadCaseName,
	thinkingCase,
	threadCase,
} from './mobile-thread.pair.config'
import { MobileCommentThreadPairDemo, MobileThinkingRowPairDemo } from './mobile-thread.pair.ui'

const meta = {
	title: 'Ports/MobileThread',
	parameters: { layout: 'fullscreen', viewport: { defaultViewport: 'mobile1' } },
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

function ReactThinking({ name }: { name: ThinkingCaseName }) {
	const config = thinkingCase(name)
	const [toggled, setToggled] = useState(false)
	return (
		<MobileThinkingRow
			event={THINKING_EVENT}
			durationSeconds={config.durationSeconds}
			isStreaming={config.isStreaming}
			isExpanded={toggled ? !config.isExpanded : config.isExpanded}
			onToggleExpand={() => setToggled((value) => !value)}
		/>
	)
}

export const ReactThinkingCollapsed: Story = { render: () => <ReactThinking name="collapsed" /> }
export const PortThinkingCollapsed: Story = {
	render: () => <Island component={MobileThinkingRowPairDemo} props={{ name: 'collapsed' }} />,
}
export const ReactThinkingExpanded: Story = { render: () => <ReactThinking name="expanded" /> }
export const PortThinkingExpanded: Story = {
	render: () => <Island component={MobileThinkingRowPairDemo} props={{ name: 'expanded' }} />,
}
export const ReactThinkingStreaming: Story = { render: () => <ReactThinking name="streaming" /> }
export const PortThinkingStreaming: Story = {
	render: () => <Island component={MobileThinkingRowPairDemo} props={{ name: 'streaming' }} />,
}

function ReactThread({ name }: { name: ThreadCaseName }) {
	const config = threadCase(name)
	const actionLabels = config.actionLabels ?? []
	return (
		<div className="bg-background px-4 py-2">
			<MobileCommentThread
				rootComment={{ ...ROOT_COMMENT, is_resolved: config.resolved === true }}
				replies={REPLIES}
				currentUserId={config.currentUserId}
				userLookup={USER_LOOKUP}
				showAnchorContext={config.showAnchorContext}
				onJumpToBlock={config.canJumpToBlock ? noop : undefined}
				anchorText={config.anchorText}
				anchorStatus={config.anchorStatus}
				isUnread={config.isUnread}
				onReply={noop}
				onEdit={noop}
				onDelete={noop}
				actions={
					actionLabels.length > 0
						? actionLabels.map((label) => (
								<button key={label} type="button" className="text-xs text-muted-foreground" onClick={noop}>
									{label}
								</button>
							))
						: undefined
				}
			/>
		</div>
	)
}

export const ReactThreadOwn: Story = { render: () => <ReactThread name="own" /> }
export const PortThreadOwn: Story = {
	render: () => <Island component={MobileCommentThreadPairDemo} props={{ name: 'own' }} />,
}
export const ReactThreadOther: Story = { render: () => <ReactThread name="other" /> }
export const PortThreadOther: Story = {
	render: () => <Island component={MobileCommentThreadPairDemo} props={{ name: 'other' }} />,
}
export const ReactThreadAnchored: Story = { render: () => <ReactThread name="anchored" /> }
export const PortThreadAnchored: Story = {
	render: () => <Island component={MobileCommentThreadPairDemo} props={{ name: 'anchored' }} />,
}
export const ReactThreadOutdated: Story = { render: () => <ReactThread name="outdated" /> }
export const PortThreadOutdated: Story = {
	render: () => <Island component={MobileCommentThreadPairDemo} props={{ name: 'outdated' }} />,
}
