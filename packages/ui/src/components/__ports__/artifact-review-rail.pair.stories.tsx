import type { Meta, StoryObj } from '@storybook/react'

import '../../artifact-viewer-v2/artifact-viewer-v2.css'
import { ArtifactReviewRail } from '../../artifact-viewer-v2/comments/ArtifactReviewRail'
import { CommentVisibilityToggle } from '../../artifact-viewer-v2/comments/CommentVisibilityToggle'
import { Island } from '../../effect-ui/Island'
import { ReviewRailPairDemo, VisibilityTogglePairDemo } from './artifact-comments-rest.pair.ui'

const meta = { title: 'Ports/ArtifactReviewRail', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const frame = { width: '16rem', height: '10rem' } as const

export const ReactThreads: Story = {
	render: () => (
		<div style={frame}>
			<ArtifactReviewRail>
				<div>First thread</div>
				<div>Second thread</div>
			</ArtifactReviewRail>
		</div>
	),
}
export const PortThreads: Story = { render: () => <Island component={ReviewRailPairDemo} props={{ variant: 'threads' }} /> }

export const ReactEmpty: Story = {
	render: () => (
		<div style={frame}>
			<ArtifactReviewRail>{null}</ArtifactReviewRail>
		</div>
	),
}
export const PortEmpty: Story = { render: () => <Island component={ReviewRailPairDemo} props={{ variant: 'empty' }} /> }

export const ReactResolvedOnly: Story = {
	render: () => (
		<div style={frame}>
			<ArtifactReviewRail className="artifact-viewer-v2-review-rail-resolved-only">
				<div>First thread</div>
				<div>Second thread</div>
			</ArtifactReviewRail>
		</div>
	),
}
export const PortResolvedOnly: Story = {
	render: () => <Island component={ReviewRailPairDemo} props={{ variant: 'resolved-only' }} />,
}

export const ReactToggleOpen: Story = {
	render: () => (
		<div style={{ width: '16rem' }}>
			<CommentVisibilityToggle value="open" onChange={() => {}} />
		</div>
	),
}
export const PortToggleOpen: Story = {
	render: () => <Island component={VisibilityTogglePairDemo} props={{ value: 'open' }} />,
}

export const ReactToggleResolved: Story = {
	render: () => (
		<div style={{ width: '16rem' }}>
			<CommentVisibilityToggle value="resolved" onChange={() => {}} />
		</div>
	),
}
export const PortToggleResolved: Story = {
	render: () => <Island component={VisibilityTogglePairDemo} props={{ value: 'resolved' }} />,
}

export const ReactToggleAll: Story = {
	render: () => (
		<div style={{ width: '16rem' }}>
			<CommentVisibilityToggle value="all" onChange={() => {}} />
		</div>
	),
}
export const PortToggleAll: Story = {
	render: () => <Island component={VisibilityTogglePairDemo} props={{ value: 'all' }} />,
}
