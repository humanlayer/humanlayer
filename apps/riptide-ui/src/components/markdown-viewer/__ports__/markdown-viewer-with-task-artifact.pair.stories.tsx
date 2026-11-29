import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { MarkdownViewer } from '../MarkdownViewerWithTaskArtifact'
import { MarkdownViewerWithTaskArtifactDemo, TASK_ARTIFACT_SAMPLE } from './markdown-viewer-with-task-artifact.pair.ui'

const meta = { title: 'Ports/MarkdownViewerWithTaskArtifact', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const ReactTaskArtifact: Story = {
	render: () => (
		<div className="w-[720px] p-4">
			<MarkdownViewer content={TASK_ARTIFACT_SAMPLE} />
		</div>
	),
}
export const PortTaskArtifact: Story = {
	render: () => <Island component={MarkdownViewerWithTaskArtifactDemo} props={{}} />,
}
