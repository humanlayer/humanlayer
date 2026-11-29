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
import { createContext, type ReactNode, use, useRef, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useUnreadStore } from '@/hooks/stores/unreadStore'
import { useMountEffect } from '@/hooks/useMountEffect'
import { WiredTaskNavigation } from '@/minimalist/components/WiredTaskNavigation'
import { MinimalistPortalContext } from '@/minimalist/lib/portal'
import { UiProvider } from '@/minimalist/lib/ui-state'
import { useRiptideApi } from '@/orpc/client'
import { projectsV2ListQuery } from '@/queries/projects-v2'
import '@/minimalist/styles.css'

import { WiredTaskNavigationPairDemo } from './wired-task-navigation.pair.ui'

const meta = { title: 'Ports/WiredTaskNavigation', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const TASK_ID = 't1'

// The scripted scenes unread sessions and type into fields: every story starts from the same state.
const resetState = () => {
	useUnreadStore.setState({ unreadSessionIds: new Set(['s1']) })
	return true
}

const Frame = ({ children }: { children: ReactNode }) => {
	const [portal, setPortal] = useState<HTMLDivElement | null>(null)
	useState(resetState)
	return (
		<div className="minimalist-ui" style={{ width: 420, height: 640, position: 'relative' }}>
			<MinimalistPortalContext.Provider value={portal}>
				<UiProvider>{children}</UiProvider>
			</MinimalistPortalContext.Provider>
			<div ref={setPortal} />
		</div>
	)
}

// The preview's router never renders a match, and the navigation's hooks need one around them: this router renders the
// story's content as its index route, as the app renders the navigation inside its routes.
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

// Does what the user does once the tree has drawn, in the React and the port stories alike.
function ActOnMount({
	children,
	selector,
	event,
}: {
	children: ReactNode
	selector: string
	event: 'click' | 'contextmenu'
}) {
	const host = useRef<HTMLDivElement>(null)
	useMountEffect(() => {
		const timer = setTimeout(() => {
			const target = host.current?.querySelector<HTMLElement>(selector)
			if (event === 'click') {
				target?.click()
			} else {
				target?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
			}
		}, 500)
		return () => clearTimeout(timer)
	})
	return (
		<div ref={host} style={{ display: 'contents' }}>
			{children}
		</div>
	)
}

const collectionOf = <Row extends { id: string }>(rows: Row[]) =>
	createCollection<Row, string>({
		id: `wired-task-navigation-${crypto.randomUUID()}`,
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

const taskRows = [
	{
		id: TASK_ID,
		name: 'Fix the flaky retry test in the daemon',
		workspace_id: 'ws1',
		project_id: null,
		organization_id: 'org',
		resource_owner_user_id: 'owner-user',
		created_by: 'owner-user',
		created_at: 1_700_000_000_000n,
		updated_at: 1_700_000_000_000n,
		default_working_directory: '/Users/me/code/humanlayer/apps/riptide-ui',
		workspace_state: { repos: [{ primary: true, branch: 'rpi/fix-flaky-test' }] },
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
	},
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
	sessionRow('s2', 100_000, { title: 'Write the plan', status: 'running', labels: ['rpi:plan'] }),
	sessionRow('s3', 200_000, { title: 'Implement the fix', status: 'needs_approval' }),
	sessionRow('s4', 300_000, { title: 'Old attempt', archived: true }),
]

const artifactRow = (id: string, fileName: string, updated: number) => ({
	id,
	task_id: TASK_ID,
	task_slug: 'fix-flaky-test',
	file_name: fileName,
	is_deleted: false,
	last_updated_at: BigInt(1_700_000_000_000 + updated),
	resource_owner_user_id: 'owner-user',
	share_key: null,
	share_enabled: false,
	frontmatter: null,
})

const artifactRows = [
	artifactRow('a1', 'task.md', 0),
	artifactRow('a2', 'research/flaky-retry.md', 10_000),
	artifactRow('a3', 'plans/fix-flaky-retry.md', 20_000),
	artifactRow('a4', 'screenshots/failing-run.png', 30_000),
]

const hostRows = [
	{
		id: 'vm',
		host_id: 'vm',
		user_id: 'teammate-user',
		organization_id: 'org',
		host_name: 'build-box',
		status: 'online',
		last_seen: BigInt(Date.now()),
	},
]

const empty = () => collectionOf([] as { id: string }[])

// What the navigation and its details read of the sync context: a task with four sessions, four documents and a host.
const useStagedSync = () => {
	const [sync] = useState(() => ({
		tasksCollection: collectionOf(taskRows),
		sessionsCollection: collectionOf(sessionRows),
		artifactsMetadataCollection: collectionOf(artifactRows),
		onlineHostsCollection: collectionOf(hostRows),
		artifactCommentsCollection: empty(),
		diffCommentsCollection: empty(),
		taskOrganizationAclsCollection: empty(),
		taskUserAclsCollection: empty(),
		taskUserSettingsCollection: empty(),
		eventsCollection: empty(),
		approvalsCollection: empty(),
		queuedMessagesCollection: empty(),
	}))
	return sync
}

// The React navigation draws ported children (its details, its resize handles) through islands, which read the bridge too.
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
	const internal = { confirmTx: {} }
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

const reactNav = (scene?: { selector: string; event: 'click' | 'contextmenu' }): Story => ({
	render: () => {
		const nav = (
			<div className="task-layout" style={{ height: '100%' }}>
				<WiredTaskNavigation taskId={TASK_ID} sessionId="s2" />
			</div>
		)
		return (
			<Frame>
				<WithMatchedRouter>
					<WithSync>
						{scene ? (
							<ActOnMount selector={scene.selector} event={scene.event}>
								{nav}
							</ActOnMount>
						) : (
							nav
						)}
					</WithSync>
				</WithMatchedRouter>
			</Frame>
		)
	},
})

const portNav = (scene?: { selector: string; event: 'click' | 'contextmenu' }): Story => ({
	render: () => {
		const nav = (
			<div className="task-layout" style={{ height: '100%' }}>
				<Island component={WiredTaskNavigationPairDemo} props={{ taskId: TASK_ID, sessionId: 's2' }} />
			</div>
		)
		return (
			<Frame>
				<WithSync>
					{scene ? (
						<ActOnMount selector={scene.selector} event={scene.event}>
							{nav}
						</ActOnMount>
					) : (
						nav
					)}
				</WithSync>
			</Frame>
		)
	},
})

export const ReactNavigation = reactNav()
export const PortNavigation = portNav()

const SESSION_ROW = { selector: '.task-nav-sessions .task-nav-entries .row', event: 'contextmenu' } as const
export const ReactSessionMenu = reactNav(SESSION_ROW)
export const PortSessionMenu = portNav(SESSION_ROW)

const ARTIFACT_ROW = { selector: '.task-nav-group[aria-label="Artifacts"] .row', event: 'contextmenu' } as const
export const ReactArtifactMenu = reactNav(ARTIFACT_ROW)
export const PortArtifactMenu = portNav(ARTIFACT_ROW)

const RENAME = { selector: '.task-rename', event: 'click' } as const
export const ReactRenaming = reactNav(RENAME)
export const PortRenaming = portNav(RENAME)

const ARCHIVED = { selector: '.task-history', event: 'click' } as const
export const ReactArchivedShown = reactNav(ARCHIVED)
export const PortArchivedShown = portNav(ARCHIVED)
