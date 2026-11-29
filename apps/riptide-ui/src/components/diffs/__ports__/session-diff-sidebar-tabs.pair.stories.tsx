import { Tabs } from '@humanlayer/ui/components/tabs'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createCollection, localOnlyCollectionOptions } from '@tanstack/db'
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ReactNode } from 'react'

import { TaskDiffContext, type TaskDiffResource } from '@/components/diffs/task-diff-context'
import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { TaskDiffVisibilityStoreProvider } from '@/hooks/stores/taskDiffVisibilityStore'

import { SessionDiffSidebarTabs } from '../SessionDiffSidebarTabs'
import { SESSION_ID, SIDEBAR_MODEL, type SidebarTab, SessionDiffSidebarTabsDemo } from './diff-review-shells.pair.ui'
import { TASK_ID } from './task-diff-review-workspace.pair.ui'

const meta = { title: 'Ports/SessionDiffSidebarTabs', parameters: { layout: 'padded' } } satisfies Meta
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

// The Diffs tab asks which agent the session has: an empty sessions collection answers that it has none.
// SAFETY: a story: only `sessionsCollection` is read, and only through a live query.
const SYNC = {
	sessionsCollection: createCollection(
		localOnlyCollectionOptions<{ id: string }>({ getKey: (row) => row.id, gcTime: 0 }),
	),
} as never
// SAFETY: a story: only `confirmTx.diffComments` is read, and only when a write is confirmed.
const SYNC_INTERNAL = { confirmTx: {} } as never

const Frame = ({ children }: { children: ReactNode }) => (
	<div className="flex h-[560px] w-[420px] min-w-0 flex-col overflow-hidden rounded border bg-background font-mono">
		{children}
	</div>
)

const withReact = (tab: SidebarTab): Story => ({
	render: () => (
		<SyncContext.Provider value={SYNC}>
			<SyncInternalContext.Provider value={SYNC_INTERNAL}>
				<TaskDiffContext.Provider value={RESOURCE}>
					<TaskDiffVisibilityStoreProvider taskId={TASK_ID}>
						<Frame>
							<Tabs value={tab} className="min-h-0 flex-1 gap-0">
								<SessionDiffSidebarTabs
									activeTab={tab}
									model={SIDEBAR_MODEL}
									sessionId={SESSION_ID}
									onOpenPlacement={() => {}}
									onReviewClose={() => {}}
								/>
							</Tabs>
						</Frame>
					</TaskDiffVisibilityStoreProvider>
				</TaskDiffContext.Provider>
			</SyncInternalContext.Provider>
		</SyncContext.Provider>
	),
})

const withPort = (tab: SidebarTab): Story => ({
	render: () => (
		<Frame>
			<Island component={SessionDiffSidebarTabsDemo} props={{ tab }} />
		</Frame>
	),
})

export const ReactChanges = withReact('changes')
export const PortChanges = withPort('changes')
export const ReactDiffs = withReact('diffs')
export const PortDiffs = withPort('diffs')
