import { HotkeysProvider, useHotkeysScopeContext } from '@humanlayer/react-hotkeys-hook'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Publish } from '@humanlayer/ui/effect-ui/PublishBridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ReactNode } from 'react'

import { TaskDiffContext, type TaskDiffResource } from '@/components/diffs/task-diff-context'
import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { HotkeyScopesBridge } from '@/effect-ui/bridge-keys'
import { TaskDiffVisibilityStoreProvider } from '@/hooks/stores/taskDiffVisibilityStore'

import { DiffFullscreenReview } from '../DiffFullscreenReview'
import { DiffFullscreenReviewDemo } from './diff-review-shells.pair.ui'
import { MODELS, TASK_ID } from './task-diff-review-workspace.pair.ui'

const meta = { title: 'Ports/DiffFullscreenReview', parameters: { layout: 'fullscreen' } } satisfies Meta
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

// SAFETY: a story: nothing reads a collection before a comment is written.
const SYNC = {} as never
// SAFETY: a story: only `confirmTx.diffComments` is read, and only when a write is confirmed.
const SYNC_INTERNAL = { confirmTx: {} } as never

// The boundary reads the hotkey scopes of the nearest provider: the Island's tree reads them from the bridge.
function PublishScopes() {
	return <Publish bridge={HotkeyScopesBridge} value={useHotkeysScopeContext()} />
}

const Scoped = ({ children }: { children: ReactNode }) => (
	<HotkeysProvider initiallyActiveScopes={['*', '.']}>
		<PublishScopes />
		{children}
	</HotkeysProvider>
)

export const ReactFullscreen: Story = {
	render: () => (
		<Scoped>
			<SyncContext.Provider value={SYNC}>
				<SyncInternalContext.Provider value={SYNC_INTERNAL}>
					<TaskDiffContext.Provider value={RESOURCE}>
						<TaskDiffVisibilityStoreProvider taskId={TASK_ID}>
							<DiffFullscreenReview model={MODELS.fullscreen} />
						</TaskDiffVisibilityStoreProvider>
					</TaskDiffContext.Provider>
				</SyncInternalContext.Provider>
			</SyncContext.Provider>
		</Scoped>
	),
}

export const PortFullscreen: Story = {
	render: () => (
		<Scoped>
			<Island component={DiffFullscreenReviewDemo} props={{}} />
		</Scoped>
	),
}
