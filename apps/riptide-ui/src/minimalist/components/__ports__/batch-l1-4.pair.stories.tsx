import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react'
import { createCollection } from '@tanstack/db'
import { useQueryClient } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { NewTask } from '@/minimalist/components/NewTask'
import { SharedComposer } from '@/minimalist/components/SharedComposer'
import { MinimalistPortalContext } from '@/minimalist/lib/portal'
import { UiProvider } from '@/minimalist/lib/ui-state'
import { useRiptideApi } from '@/orpc/client'
import { projectsV2ListQuery } from '@/queries/projects-v2'
import '@/minimalist/styles.css'

import { COMPOSER_CATALOG, COMPOSER_SETTINGS } from './batch-l0-6.pair.ui'
import { NewTaskPairDemo, SHARED_KEY, SharedComposerPairDemo } from './batch-l1-4.pair.ui'

const meta = { title: 'Ports/BatchL14', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const TASK_ID = 't1'

const Frame = ({ children, width = 900, height = 640 }: { children: ReactNode; width?: number; height?: number }) => {
	const [portal, setPortal] = useState<HTMLDivElement | null>(null)
	return (
		<div className="minimalist-ui" style={{ width, height, position: 'relative' }}>
			<MinimalistPortalContext.Provider value={portal}>
				<UiProvider>{children}</UiProvider>
			</MinimalistPortalContext.Provider>
			<div ref={setPortal} />
		</div>
	)
}

// The React page reads the router: a router of its own draws it, as the app does inside its routes.
function InRoute({ children }: { children: ReactNode }) {
	const [router] = useState(() => {
		const rootRoute = createRootRoute({ component: () => <>{children}</> })
		const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: () => null })
		return createRouter({
			routeTree: rootRoute.addChildren([indexRoute]),
			history: createMemoryHistory({ initialEntries: ['/'] }),
		})
	})
	return <RouterProvider router={router} />
}

const collectionOf = <Row extends { id: string }>(rows: Row[]) =>
	createCollection<Row, string>({
		id: `batch-l1-4-${crypto.randomUUID()}`,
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

const NOV_2023 = 1_700_000_000_000n

const taskRows = [
	{
		id: TASK_ID,
		name: 'Fix the flaky retry test in the daemon',
		workspace_id: null,
		project_id: null,
		organization_id: 'org',
		resource_owner_user_id: undefined,
		created_by: undefined,
		created_at: NOV_2023,
		updated_at: NOV_2023,
		default_working_directory: '/Users/me/code/humanlayer',
		workspace_spec: null,
		archived: false,
		is_draft: false,
		workflow_type: 'outline_only',
		worktree_timing: 'later',
		ticket_id: null,
		ticket_url: null,
		auto_advance_questions_to_research: false,
		auto_advance_research_to_design: false,
		auto_advance_plan_to_worktree: false,
		auto_advance_worktree_to_implementation: false,
		auto_advance_implementation_to_pr: false,
		slack_notifications_muted: false,
	},
]

const sessionRows = [
	{
		id: 's1',
		task_id: TASK_ID,
		status: 'ready_for_input',
		archived: false,
		host_id: 'vm',
		created_by: undefined,
		resource_owner_user_id: undefined,
		created_at: NOV_2023,
		updated_at: NOV_2023,
		last_activity_at: NOV_2023,
		labels: [],
		title: 'Reproduce the failure',
		summary: null,
		working_directory: '/Users/me/code/humanlayer',
	},
]

const hostRows = [
	{
		id: 'vm',
		host_id: 'vm',
		// No user is signed in on the story, so the host that names none is "yours".
		user_id: undefined,
		organization_id: 'org',
		host_name: 'build-box',
		status: 'online',
		last_seen: BigInt(Date.now()),
	},
]

const projectRows = [
	{
		id: 'humanlayer',
		name: 'HumanLayer',
		description: 'The agent workspace',
		repositories: [{ repositoryIdentity: 'github.com/humanlayer/humanlayer', default: true }],
		resourceOwnerUserId: undefined,
	},
]

const empty = () => collectionOf([] as { id: string }[])

// What the page and the task navigation read of the sync context.
const useStagedSync = () => {
	const [sync] = useState(() => ({
		tasksCollection: collectionOf(taskRows),
		sessionsCollection: collectionOf(sessionRows),
		onlineHostsCollection: collectionOf(hostRows),
		artifactsMetadataCollection: empty(),
		agentSlashCommandsCollection: empty(),
		taskWorkspaceSetupForHostCollection: empty(),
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

function WithSync({ children, port = false }: { children: ReactNode; port?: boolean }) {
	const sync = useStagedSync()
	const queryClient = useQueryClient()
	const { queryClient: api } = useRiptideApi()
	useState(() => {
		queryClient.setQueryData(projectsV2ListQuery(api).queryKey, { projects: projectRows })
		queryClient.setQueryData(['projects', 'v2', 'archived'], { projects: [] })
		queryClient.setQueryData(
			api.projects.v2.repositorySources.get.queryOptions({
				input: { projectId: 'humanlayer', hostId: 'vm' },
				context: { silent: true },
			}).queryKey,
			{ sources: {} },
		)
		return null
	})
	// The preview's publisher stages the real sync again whenever auth changes: this renders after it and stages the story's.
	useAuth()
	const internal = { confirmTx: {} }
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

// -- NewTask -----------------------------------------------------------------------------------------------------------

export const ReactNewTask: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<div className="app" style={{ width: '100%', height: '100%' }}>
					<InRoute>
						<NewTask />
					</InRoute>
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortNewTask: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<div className="app" style={{ width: '100%', height: '100%' }}>
					<Island component={NewTaskPairDemo} props={{}} />
				</div>
			</WithSync>
		</Frame>
	),
}

export const ReactNewSession: Story = {
	render: () => (
		<Frame width={1200}>
			<WithSync>
				<div className="app" style={{ width: '100%', height: '100%' }}>
					<InRoute>
						<NewTask existingTaskId={TASK_ID} />
					</InRoute>
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortNewSession: Story = {
	render: () => (
		<Frame width={1200}>
			<WithSync port>
				<div className="app" style={{ width: '100%', height: '100%' }}>
					<Island component={NewTaskPairDemo} props={{ existingTaskId: TASK_ID }} />
				</div>
			</WithSync>
		</Frame>
	),
}

// -- SharedComposer ----------------------------------------------------------------------------------------------------

const noop = () => {}

const sharedOptions = {
	...SHARED_KEY,
	getAccessToken: () => Promise.resolve('token'),
	syncOrigin: import.meta.env.VITE_PUBLIC_SYNC_ORIGIN,
}

const sharedComposer = (running: boolean) => (
	<SharedComposer
		options={sharedOptions}
		onSend={() => Promise.resolve(true)}
		value=""
		onChange={noop}
		onSubmit={noop}
		onStop={running ? noop : undefined}
		placeholder="Ask for follow-up changes"
		running={running}
		settings={COMPOSER_SETTINGS}
		onSettingsChange={noop}
		catalog={COMPOSER_CATALOG}
	>
		<div className="muted">Above the input</div>
	</SharedComposer>
)

export const ReactSharedComposer: Story = {
	render: () => (
		<Frame width={760} height={320}>
			<WithSync>
				<div className="app" style={{ width: '100%', height: '100%' }}>
					{sharedComposer(false)}
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortSharedComposer: Story = {
	render: () => (
		<Frame width={760} height={320}>
			<WithSync port>
				<div className="app" style={{ width: '100%', height: '100%' }}>
					<Island component={SharedComposerPairDemo} props={{ running: false }} />
				</div>
			</WithSync>
		</Frame>
	),
}

export const ReactSharedComposerRunning: Story = {
	render: () => (
		<Frame width={760} height={320}>
			<WithSync>
				<div className="app" style={{ width: '100%', height: '100%' }}>
					{sharedComposer(true)}
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortSharedComposerRunning: Story = {
	render: () => (
		<Frame width={760} height={320}>
			<WithSync port>
				<div className="app" style={{ width: '100%', height: '100%' }}>
					<Island component={SharedComposerPairDemo} props={{ running: true }} />
				</div>
			</WithSync>
		</Frame>
	),
}
