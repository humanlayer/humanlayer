import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ReactNode } from 'react'

import { TaskDiffContext, type TaskDiffResource } from '@/components/diffs/task-diff-context'
import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { TaskDiffVisibilityStoreProvider } from '@/hooks/stores/taskDiffVisibilityStore'

import { TaskDiffReviewWorkspace } from '../TaskDiffReviewWorkspace'
import {
	MODELS,
	type Scene,
	SHOWS_FILE_TREE,
	TASK_ID,
	TaskDiffReviewWorkspaceDemo,
} from './task-diff-review-workspace.pair.ui'

const meta = { title: 'Ports/TaskDiffReviewWorkspace', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const RESOURCE = {
	taskId: TASK_ID,
	organizationId: 'org-1',
	workspaceId: null,
	workspaceState: null,
	// SAFETY: the files stream is not open (the task has no workspace), so nothing reads the databases.
	databases: {} as TaskDiffResource['databases'],
	filesStatus: 'loading',
	filesError: null,
	protocol: 'probing',
	versionsStatus: 'loading',
	versionsError: null,
} satisfies TaskDiffResource

// The React workspace asks the sync contexts for collections when it renders its comment actions; no write happens here.
// SAFETY: a story: nothing reads a collection before a comment is written.
const SYNC = {} as never
// SAFETY: a story: only `confirmTx.diffComments` is read, and only when a write is confirmed.
const SYNC_INTERNAL = { confirmTx: {} } as never

const Frame = ({ children }: { children: ReactNode }) => (
	<div className="flex h-[560px] w-[960px] min-w-0 overflow-hidden rounded border bg-background font-mono">{children}</div>
)

const withReact = (scene: Scene): Story => ({
	render: () => (
		<SyncContext.Provider value={SYNC}>
			<SyncInternalContext.Provider value={SYNC_INTERNAL}>
				<TaskDiffContext.Provider value={RESOURCE}>
					<TaskDiffVisibilityStoreProvider taskId={TASK_ID}>
						<Frame>
							<TaskDiffReviewWorkspace
								model={MODELS[scene]}
								isFullscreen={scene === 'fullscreen'}
								showFileTree={SHOWS_FILE_TREE[scene]}
								onClose={() => {}}
								onFullscreenToggle={() => {}}
							/>
						</Frame>
					</TaskDiffVisibilityStoreProvider>
				</TaskDiffContext.Provider>
			</SyncInternalContext.Provider>
		</SyncContext.Provider>
	),
})

const withPort = (scene: Scene): Story => ({
	render: () => (
		<Frame>
			<Island component={TaskDiffReviewWorkspaceDemo} props={{ scene }} />
		</Frame>
	),
})

export const ReactUpdateRequired = withReact('update-required')
export const PortUpdateRequired = withPort('update-required')
export const ReactMissingFile = withReact('missing-file')
export const PortMissingFile = withPort('missing-file')
export const ReactFullscreen = withReact('fullscreen')
export const PortFullscreen = withPort('fullscreen')
