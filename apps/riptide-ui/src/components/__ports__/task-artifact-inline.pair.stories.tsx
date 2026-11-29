import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useAuth } from '@workos-inc/authkit-react'
import type { ReactNode } from 'react'

import { SyncBridge } from '@/effect-ui/bridge-keys'

import { ArtifactImagePreview, TaskArtifactMarkdownElement } from '../TaskArtifactInline'
import {
	ArtifactImagePreview as ArtifactImagePreviewPort,
	TaskArtifactMarkdownElement as TaskArtifactMarkdownElementPort,
} from '../TaskArtifactInline.ui'

const meta = { title: 'Ports/TaskArtifactInline', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const IMAGE =
	"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='320' height='180'><rect width='320' height='180' fill='%234f46e5'/><circle cx='160' cy='90' r='50' fill='%23fbbf24'/></svg>"

const HOST_PATH = '/tmp/screenshot.png'
const TASK_PATH = '.humanlayer/tasks/shared-demo/preview.html'

// Inline content sits in running text, as markdown draws it.
const Paragraph = ({ children }: { children: ReactNode }) => (
	<div className="w-[520px] text-sm leading-6">Text before {children} and text after.</div>
)

// The markdown element reads the sync context: none here, as for a reader who is signed out.
function PortFrame({ children }: { children: ReactNode }) {
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	stageBridge(SyncBridge, null)
	return <Paragraph>{children}</Paragraph>
}

export const ReactPreview: Story = {
	render: () => (
		<Paragraph>
			<ArtifactImagePreview url={IMAGE} alt="Screenshot of the login page" imageClassName="max-h-96" />
		</Paragraph>
	),
}
export const PortPreview: Story = {
	render: () => (
		<PortFrame>
			<Island
				component={ArtifactImagePreviewPort}
				props={{ url: IMAGE, alt: 'Screenshot of the login page', imageClass: 'max-h-96' }}
			/>
		</PortFrame>
	),
}

export const ReactHostImage: Story = {
	render: () => (
		<Paragraph>
			<TaskArtifactMarkdownElement path={HOST_PATH} />
		</Paragraph>
	),
}
export const PortHostImage: Story = {
	render: () => (
		<PortFrame>
			<Island component={TaskArtifactMarkdownElementPort} props={{ path: HOST_PATH, sessionTaskId: null }} />
		</PortFrame>
	),
}

export const ReactNoSync: Story = {
	render: () => (
		<Paragraph>
			<TaskArtifactMarkdownElement path={TASK_PATH} />
		</Paragraph>
	),
}
export const PortNoSync: Story = {
	render: () => (
		<PortFrame>
			<Island component={TaskArtifactMarkdownElementPort} props={{ path: TASK_PATH, sessionTaskId: null }} />
		</PortFrame>
	),
}
