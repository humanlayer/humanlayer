import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react'
import { createCollection } from '@tanstack/db'
import { useQueryClient } from '@tanstack/react-query'
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	RouterProvider,
} from '@tanstack/react-router'
import { useAuth } from '@workos-inc/authkit-react'
import { createContext, type ReactNode, use, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { UpdateProvider } from '@/hooks/use-update'
import { AppShell } from '@/minimalist/components/AppShell'
import { MinimalistTaskPage } from '@/minimalist/components/TaskPage'
import { MinimalistPortalContext } from '@/minimalist/lib/portal'
import { UiProvider } from '@/minimalist/lib/ui-state'
import { useRiptideApi } from '@/orpc/client'
import { projectsV2ListQuery } from '@/queries/projects-v2'
import '@/minimalist/styles.css'

import { AppShellPairDemo, TaskPagePairDemo } from './batch-l4-4.pair.ui'

const meta = { title: 'Ports/BatchL44', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

// The React sync line reads this as a store snapshot, so it must be the same array every time.
const NO_OFFLINE: string[] = []

const TASK_ID = 't1'
const EMPTY_TASK_ID = 't2'

const Frame = ({ children }: { children: ReactNode }) => {
	const [portal, setPortal] = useState<HTMLDivElement | null>(null)
	return (
		<div className="minimalist-ui" style={{ width: 1100, height: 640, position: 'relative', display: 'flex' }}>
			<MinimalistPortalContext.Provider value={portal}>
				<UiProvider>{children}</UiProvider>
			</MinimalistPortalContext.Provider>
			<div ref={setPortal} />
		</div>
	)
}

// The preview's router never renders a match, and the hooks need one around them: this router renders the story's
// content as its index route, as the app renders the page inside its routes.
const StoryContent = createContext<ReactNode>(null)
const rootRoute = createRootRoute({ component: () => <Outlet /> })
const indexRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: '/',
	component: () => <>{use(StoryContent)}</>,
})
const matchedRouter = createRouter({
	routeTree: rootRoute.addChildren([indexRoute]),
	history: createMemoryHistory({ initialEntries: ['/'] }),
})

function WithMatchedRouter({ children }: { children: ReactNode }) {
	return (
		<StoryContent.Provider value={children}>
			<RouterProvider router={matchedRouter} />
		</StoryContent.Provider>
	)
}

const collectionOf = <Row extends { id: string }>(rows: Row[]) =>
	createCollection<Row, string>({
		id: `batch-l4-4-${crypto.randomUUID()}`,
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

const taskRow = (id: string, name: string, extra: Record<string, unknown>) => ({
	id,
	name,
	workspace_id: null,
	project_id: null,
	organization_id: 'org',
	resource_owner_user_id: 'owner-user',
	created_by: 'owner-user',
	created_at: 1_700_000_000_000n,
	updated_at: 1_700_000_000_000n,
	default_working_directory: '/Users/me/code/humanlayer/apps/riptide-ui',
	workspace_state: null,
	ticket_id: null,
	ticket_url: null,
	workflow_type: 'outline_only',
	worktree_timing: 'later',
	archived: false,
	is_draft: false,
	auto_advance_questions_to_research: false,
	auto_advance_research_to_design: false,
	auto_advance_plan_to_worktree: false,
	auto_advance_worktree_to_implementation: false,
	auto_advance_implementation_to_pr: false,
	slack_notifications_muted: false,
	...extra,
})

const taskRows = [
	taskRow(TASK_ID, 'Fix the flaky retry test in the daemon', {
		workspace_id: 'ws1',
		workspace_state: { repos: [{ primary: true, branch: 'rpi/fix-flaky-test' }] },
	}),
	taskRow(EMPTY_TASK_ID, 'A task with no session yet', {}),
]

const sessionRow = (id: string, createdAt: number, extra: Record<string, unknown>) => ({
	id,
	task_id: TASK_ID,
	status: 'ready_for_input',
	archived: false,
	host_id: 'vm',
	created_by: 'owner-user',
	resource_owner_user_id: 'owner-user',
	created_at: BigInt(1_700_000_000_000 + createdAt),
	last_activity_at: BigInt(1_700_000_000_000 + createdAt),
	updated_at: BigInt(1_700_000_000_000 + createdAt),
	labels: [],
	title: null,
	summary: null,
	working_directory: '/Users/me/code/humanlayer',
	...extra,
})

const sessionRows = [
	sessionRow('s1', 0, { title: 'Reproduce the failure', labels: ['rpi:research'] }),
	sessionRow('s2', 100_000, { title: 'Write the plan', labels: ['rpi:plan'] }),
]

const artifactRows = [
	{
		id: 'a1',
		task_id: TASK_ID,
		task_slug: 'fix-flaky-test',
		file_name: 'task.md',
		is_deleted: false,
		last_updated_at: 1_700_000_000_000n,
		resource_owner_user_id: 'owner-user',
		share_key: null,
		share_enabled: false,
		frontmatter: null,
	},
]

const hostRows = [
	{
		id: 'vm',
		host_id: 'vm',
		user_id: 'teammate-user',
		organization_id: 'org',
		host_name: 'build-box',
		status: 'online',
		last_seen: 1_700_000_000_000n,
	},
]

const empty = () => collectionOf([] as { id: string }[])

const useStagedSync = () => {
	const [sync] = useState(() => ({
		tasksCollection: collectionOf(taskRows),
		sessionsCollection: collectionOf(sessionRows),
		artifactsMetadataCollection: collectionOf(artifactRows),
		onlineHostsCollection: collectionOf(hostRows),
		artifactsCollection: empty(),
		artifactCommentsCollection: empty(),
		diffCommentsCollection: empty(),
		taskOrganizationAclsCollection: empty(),
		taskUserAclsCollection: empty(),
		taskUserSettingsCollection: empty(),
		taskWorkspaceSetupForHostCollection: empty(),
		agentSlashCommandsCollection: empty(),
		providerLoginRequestsCollection: empty(),
		eventsCollection: empty(),
		approvalsCollection: empty(),
		queuedMessagesCollection: empty(),
	}))
	return sync
}

function WithSync({ children }: { children: ReactNode }) {
	const sync = useStagedSync()
	const queryClient = useQueryClient()
	const { queryClient: api } = useRiptideApi()
	useState(() => {
		queryClient.setQueryData(projectsV2ListQuery(api).queryKey, { projects: [] })
		queryClient.setQueryData(['projects', 'v2', 'archived'], { projects: [] })
		queryClient.setQueryData(
			api.integrations.github.pullRequests.listPullRequestBranches.queryOptions({
				input: { taskId: TASK_ID },
				context: { silent: true },
			}).queryKey,
			{ branches: [] },
		)
		return null
	})
	// The preview's publisher stages the real sync again whenever auth changes: this renders after it and stages the story's.
	useAuth()
	const internal = { confirmTx: {}, tracker: { onOfflineChange: () => () => undefined, getOfflineCollections: () => NO_OFFLINE } }
	// SAFETY: a story: the ports read only the collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return (
		// SAFETY: a story: the React hooks read only what is staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

const reactTaskPage = (taskId: string, sessionId?: string): Story => ({
	render: () => (
		<Frame>
			<WithMatchedRouter>
				<WithSync>
					<MinimalistTaskPage taskId={taskId} sessionId={sessionId} />
				</WithSync>
			</WithMatchedRouter>
		</Frame>
	),
})

const portTaskPage = (taskId: string, sessionId?: string): Story => ({
	render: () => (
		<Frame>
			<WithSync>
				<Island component={TaskPagePairDemo} props={{ taskId, sessionId }} />
			</WithSync>
		</Frame>
	),
})

export const ReactTaskPage = reactTaskPage(TASK_ID, 's2')
export const PortTaskPage = portTaskPage(TASK_ID, 's2')

export const ReactTaskPageNoSession = reactTaskPage(EMPTY_TASK_ID)
export const PortTaskPageNoSession = portTaskPage(EMPTY_TASK_ID)

export const ReactAppShell: Story = {
	render: () => (
		<Frame>
			<WithMatchedRouter>
				<WithSync>
					<UpdateProvider>
						<AppShell>
							<main className="main">
								<div className="titlebar">
									<span className="title">Page</span>
								</div>
							</main>
						</AppShell>
					</UpdateProvider>
				</WithSync>
			</WithMatchedRouter>
		</Frame>
	),
}

export const PortAppShell: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<Island component={AppShellPairDemo} props={{}} />
			</WithSync>
		</Frame>
	),
}
