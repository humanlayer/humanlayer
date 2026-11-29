import { Island } from '@humanlayer/ui/effect-ui/Island'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react'
import { createCollection } from '@tanstack/db'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { PullRequestsPage } from '@/minimalist/components/PullRequestsPage'
import { WorkspaceSetup } from '@/minimalist/components/WorkspaceSetup'
import { UiProvider } from '@/minimalist/lib/ui-state'
import { projectsV2ListQuery } from '@/queries/projects-v2'
import { useRiptideApi } from '@/orpc/client'
import '@/minimalist/styles.css'

import { PullRequestsPagePairDemo, WorkspaceSetupPairDemo } from './batch-l5-8.pair.ui'

const meta = { title: 'Ports/BatchL58', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const TASK_ID = 't1'

const Frame = ({ children }: { children: ReactNode }) => (
	<div className="minimalist-ui" style={{ width: 760, height: 360, position: 'relative' }}>
		<UiProvider>{children}</UiProvider>
	</div>
)

const collectionOf = <Row extends { id: string }>(rows: Row[]) =>
	createCollection<Row, string>({
		id: `batch-l5-8-${crypto.randomUUID()}`,
		getKey: (row) => row.id,
		startSync: true,
		sync: {
			sync: ({ begin, write, commit, markReady }) => {
				begin()
				for (const row of rows) {
					write({ type: 'insert', value: row })
				}
				commit()
				markReady()
			},
		},
	})

const taskRow = (workspaceId: string | null) => ({
	id: TASK_ID,
	name: 'Fix the flaky test',
	workspace_id: workspaceId,
	project_id: null,
	organization_id: 'org',
	resource_owner_user_id: 'owner-user',
	created_by: 'owner-user',
	created_at: 1_700_000_000_000n,
	updated_at: 1_700_000_000_000n,
	default_working_directory: '/Users/me/code/humanlayer',
	workspace_spec: null,
	archived: false,
	is_draft: false,
})

const useStagedSync = (workspaceId: string | null) => {
	const [sync] = useState(() => ({
		tasksCollection: collectionOf([taskRow(workspaceId)]),
		sessionsCollection: collectionOf([] as { id: string }[]),
		onlineHostsCollection: collectionOf([] as { id: string }[]),
		taskWorkspaceSetupForHostCollection: collectionOf([] as { id: string }[]),
	}))
	return sync
}

// What the query cache holds for the minimalist data: no projects, and the setup status of the task, if it has one.
function useSeededQueries(status: unknown) {
	const queryClient = useQueryClient()
	const { queryClient: api } = useRiptideApi()
	useState(() => {
		queryClient.setQueryData(projectsV2ListQuery(api).queryKey, { projects: [] })
		queryClient.setQueryData(['projects', 'v2', 'archived'], { projects: [] })
		if (status !== undefined) {
			queryClient.setQueryData(
				api.projectWorkspaces.getStatus.queryOptions({ input: { taskId: TASK_ID }, context: { silent: true } })
					.queryKey,
				status,
			)
		}
		return null
	})
}

function WithSync({
	children,
	port = false,
	workspaceId = null,
	status,
}: {
	children: ReactNode
	port?: boolean
	workspaceId?: string | null
	status?: unknown
}) {
	const sync = useStagedSync(workspaceId)
	useSeededQueries(status)
	// The preview's publisher stages the real sync again whenever auth changes: this renders after it and stages the story's.
	useAuth()
	const internal = { confirmTx: { workspaceSetup: () => Promise.resolve() } }
	if (port) {
		// SAFETY: a story: the ports read only the collections staged above.
		stageBridge(SyncBridge, sync as never)
		// SAFETY: as above.
		stageBridge(SyncInternalBridge, internal as never)
	}
	return (
		// SAFETY: a story: the React hooks read only what is staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

// Without a signed-in user the task tree is empty, so the page shows its empty state.
export const ReactPullRequestsEmpty: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<div className="app" style={{ width: '100%', height: '100%' }}>
					<PullRequestsPage />
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortPullRequestsEmpty: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<div className="app" style={{ width: '100%', height: '100%' }}>
					<Island component={PullRequestsPagePairDemo} props={{}} />
				</div>
			</WithSync>
		</Frame>
	),
}

const repository = (status: string, extra: Record<string, unknown> = {}) => ({
	repository: { setupCommand: 'bun install' },
	status: {
		status,
		repositoryIdentity: 'github.com/humanlayer/humanlayer',
		hostId: 'host-1',
		// The story has no signed-in user, so the setup belongs to "nobody": the viewer is its owner.
		userId: undefined,
		updatedAt: '2026-01-01T00:00:00.000Z',
		sourcePolicy: 'managed',
		sourcePath: null,
		...extra,
	},
})

const workspaceStatus = (repositories: unknown[]) => ({
	workspace: { projectId: 'p1' },
	materializations: [{ repositories }],
})

const CLONING = workspaceStatus([repository('cloning_source')])
const READY = workspaceStatus([repository('done')])
const FAILED_SOURCE = workspaceStatus([
	repository('cloning_source', {
		error: { stage: 'cloning_source', message: 'Authentication failed', stderr: 'fatal: could not read Username' },
	}),
])
const FAILED_SKIPPABLE = workspaceStatus([
	repository('running_setup_command', {
		error: { stage: 'running_setup_command', message: 'Setup failed', exitCode: 1 },
	}),
])

const reactSetup = (workspaceId: string | null, status: unknown, waiting = false): Story => ({
	render: () => (
		<Frame>
			<WithSync workspaceId={workspaceId} status={status}>
				<div>
					<WorkspaceSetup taskId={TASK_ID} waitingForWorkspace={waiting} />
				</div>
			</WithSync>
		</Frame>
	),
})
const portSetup = (workspaceId: string | null, status: unknown, waiting = false): Story => ({
	render: () => (
		<Frame>
			<WithSync port workspaceId={workspaceId} status={status}>
				<Island component={WorkspaceSetupPairDemo} props={{ taskId: TASK_ID, waitingForWorkspace: waiting }} />
			</WithSync>
		</Frame>
	),
})

export const ReactWorkspaceSetting = reactSetup('ws1', CLONING)
export const PortWorkspaceSetting = portSetup('ws1', CLONING)
export const ReactWorkspaceReady = reactSetup('ws1', READY)
export const PortWorkspaceReady = portSetup('ws1', READY)
export const ReactWorkspaceFailedSource = reactSetup('ws1', FAILED_SOURCE, true)
export const PortWorkspaceFailedSource = portSetup('ws1', FAILED_SOURCE, true)
export const ReactWorkspaceFailedSkippable = reactSetup('ws1', FAILED_SKIPPABLE)
export const PortWorkspaceFailedSkippable = portSetup('ws1', FAILED_SKIPPABLE)
export const ReactWorkspaceNone = reactSetup(null, undefined)
export const PortWorkspaceNone = portSetup(null, undefined)
