import { type ArtifactDeliveryCapability, type ProjectedCommentThread, ThreadDeliveryControl } from '@humanlayer/ui/artifact-viewer-v2'
import type { Meta, StoryObj } from '@storybook/react-vite'

import type { ResolveArtifactCommentBatch } from '../../ArtifactViewerV2'
import { ArtifactThreadDelivery } from '../ArtifactThreadDelivery'

const meta = {
	title: 'Ports/ArtifactThreadDelivery',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="w-[280px] p-4">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

// The controls read nothing from the thread until pressed.
// SAFETY: the story never presses the control, so only the root id is read.
const thread = { root: { id: 'root-1' } } as ProjectedCommentThread
const resolveBatch: ResolveArtifactCommentBatch = () => Promise.resolve()
const noop = () => {}

const reactStory = (capability: ArtifactDeliveryCapability): Story => ({
	render: () =>
		capability.kind === 'copy' ? (
			<ThreadDeliveryControl capability={capability} onCopy={noop} />
		) : (
			<ThreadDeliveryControl capability={capability} onDeliver={noop} />
		),
})
const portStory = (capability: ArtifactDeliveryCapability): Story => ({
	render: () => (
		<ArtifactThreadDelivery
			artifactId="artifact-1"
			fileName="plan.md"
			delivery={{ capability, resolveBatch }}
			thread={thread}
		/>
	),
})

export const ReactSend = reactStory({ kind: 'send', sessionId: 'session-1' })
export const PortSend = portStory({ kind: 'send', sessionId: 'session-1' })
export const ReactQueue = reactStory({ kind: 'queue', sessionId: 'session-1' })
export const PortQueue = portStory({ kind: 'queue', sessionId: 'session-1' })
export const ReactCopy = reactStory({ kind: 'copy' })
export const PortCopy = portStory({ kind: 'copy' })
