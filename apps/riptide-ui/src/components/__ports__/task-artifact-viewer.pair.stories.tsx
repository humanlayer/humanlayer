import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useAuth } from '@workos-inc/authkit-react'
import type { ReactNode } from 'react'

import { SyncBridge } from '@/effect-ui/bridge-keys'

import { TaskArtifactViewer } from '../TaskArtifactViewer'
import { TaskArtifactViewer as TaskArtifactViewerPort } from '../TaskArtifactViewer.ui'

// Only the no-sync state is paired: the synced states call `useParams`, which the preview's router has no match context for, so the React side cannot render there.
const meta = { title: 'Ports/TaskArtifactViewer', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const PATH = '.humanlayer/tasks/demo/preview.html'

const Frame = ({ children }: { children: ReactNode }) => <div className="w-[560px]">{children}</div>

export const ReactNoSync: Story = {
	render: () => (
		<Frame>
			<TaskArtifactViewer filePath={PATH} />
		</Frame>
	),
}

export const PortNoSync: Story = {
	render: function Render() {
		// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
		useAuth()
		stageBridge(SyncBridge, null)
		return (
			<Frame>
				<Island component={TaskArtifactViewerPort} props={{ filePath: PATH, sessionTaskId: null }} />
			</Frame>
		)
	},
}
