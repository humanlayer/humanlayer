import { Island } from '@humanlayer/ui/effect-ui/Island'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react'
import { createCollection } from '@tanstack/db'
import { useQueryClient } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext } from '@/components/providers/SyncContext'
import { SyncBridge } from '@/effect-ui/bridge-keys'
import { BoardPage } from '@/minimalist/components/BoardPage'
import { Composer } from '@/minimalist/components/Composer'
import { ProjectList } from '@/minimalist/components/ProjectList'
import { Prose } from '@/minimalist/components/Prose'
import { MinimalistPortalContext } from '@/minimalist/lib/portal'
import { UiProvider } from '@/minimalist/lib/ui-state'
import { projectsV2ListQuery } from '@/queries/projects-v2'
import { useRiptideApi } from '@/orpc/client'
import '@/minimalist/styles.css'

import {
	BoardPageDemo,
	COMPOSER_ATTACHMENTS,
	COMPOSER_CATALOG,
	COMPOSER_SETTINGS,
	COMPOSER_TEXT,
	ComposerDemo,
	type ComposerVariant,
	ProjectListDemo,
	PROSE_TEXT,
	ProseDemo,
} from './batch-l0-6.pair.ui'

const meta = { title: 'Ports/BatchL06', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const Frame = ({ children, width = 760, height = 420 }: { children: ReactNode; width?: number; height?: number }) => {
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

const collectionOf = <Row extends { id: string }>(rows: Row[]) =>
	createCollection<Row, string>({
		id: `batch-l0-6-${crypto.randomUUID()}`,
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

const taskRow = (id: string, name: string, directory: string) => ({
	id,
	name,
	workspace_id: null,
	project_id: null,
	organization_id: 'org',
	resource_owner_user_id: 'owner-user',
	created_by: 'owner-user',
	created_at: NOV_2023,
	updated_at: NOV_2023,
	default_working_directory: directory,
	workspace_spec: null,
	archived: false,
	is_draft: false,
})

// A session outside any task. The story has no signed-in user, so "yours" is a session that names no owner.
const sessionRow = (id: string, title: string) => ({
	id,
	task_id: null,
	title,
	summary: null,
	status: 'completed',
	archived: false,
	created_by: null,
	resource_owner_user_id: undefined,
	created_at: NOV_2023,
	updated_at: NOV_2023,
	last_activity_at: NOV_2023,
})

// Projects with no owner: without a signed-in user they are "yours", so the list shows them.
const projectRow = (id: string, name: string, description: string) => ({
	id,
	name,
	description,
	repositories: [{ repositoryIdentity: `github.com/humanlayer/${id}` }],
	resourceOwnerUserId: undefined,
})

const useStagedSync = (tasks: object[], sessions: object[]) => {
	const [sync] = useState(() => ({
		tasksCollection: collectionOf(tasks as { id: string }[]),
		sessionsCollection: collectionOf(sessions as { id: string }[]),
		onlineHostsCollection: collectionOf([] as { id: string }[]),
		artifactsMetadataCollection: collectionOf([] as { id: string }[]),
	}))
	return sync
}

function useSeededQueries(projects: object[]) {
	const queryClient = useQueryClient()
	const { queryClient: api } = useRiptideApi()
	useState(() => {
		queryClient.setQueryData(projectsV2ListQuery(api).queryKey, { projects })
		queryClient.setQueryData(['projects', 'v2', 'archived'], { projects: [] })
		return null
	})
}

function WithSync({
	children,
	port = false,
	tasks = [],
	sessions = [],
	projects = [],
}: {
	children: ReactNode
	port?: boolean
	tasks?: object[]
	sessions?: object[]
	projects?: object[]
}) {
	const sync = useStagedSync(tasks, sessions)
	useSeededQueries(projects)
	// The preview's publisher stages the real sync again whenever auth changes: this renders after it and stages the story's.
	useAuth()
	if (port) {
		// SAFETY: a story: the ports read only the collections staged above.
		stageBridge(SyncBridge, sync as never)
	}
	return (
		// SAFETY: a story: the React hooks read only what is staged above.
		<SyncContext.Provider value={sync as never}>{children}</SyncContext.Provider>
	)
}

// -- BoardPage ---------------------------------------------------------------------------------------------------------

const BOARD_TASKS = [
	taskRow('t1', 'Fix the flaky test', '/Users/me/code/humanlayer'),
	taskRow('t2', 'Draft the release notes for the next version', '/Users/me/code/humanlayer'),
	taskRow('t3', 'Rename the config keys', '/Users/me/code/website'),
]

export const ReactBoardPage: Story = {
	render: () => (
		<Frame width={900}>
			<WithSync tasks={BOARD_TASKS}>
				<div className="app" style={{ width: '100%', height: '100%' }}>
					<BoardPage />
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortBoardPage: Story = {
	render: () => (
		<Frame width={900}>
			<WithSync port tasks={BOARD_TASKS}>
				<div className="app" style={{ width: '100%', height: '100%' }}>
					<Island component={BoardPageDemo} props={{}} />
				</div>
			</WithSync>
		</Frame>
	),
}

export const ReactBoardPageEmpty: Story = {
	render: () => (
		<Frame width={900}>
			<WithSync>
				<div className="app" style={{ width: '100%', height: '100%' }}>
					<BoardPage />
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortBoardPageEmpty: Story = {
	render: () => (
		<Frame width={900}>
			<WithSync port>
				<div className="app" style={{ width: '100%', height: '100%' }}>
					<Island component={BoardPageDemo} props={{}} />
				</div>
			</WithSync>
		</Frame>
	),
}

// `useParams` needs a route match, which the preview's stub router does not render: a router of its own draws the list.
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

// -- ProjectList -------------------------------------------------------------------------------------------------------

const PROJECTS = [
	projectRow('humanlayer', 'HumanLayer', 'The agent workspace'),
	projectRow('website', 'Website', 'Marketing site'),
]
const SESSIONS = [sessionRow('s1', 'Explore the sync engine'), sessionRow('s2', 'Check the build cache')]

export const ReactProjectList: Story = {
	render: () => (
		<Frame width={300}>
			<WithSync projects={PROJECTS} sessions={SESSIONS}>
				<div className="sidebar" style={{ width: '100%', height: '100%' }}>
					<InRoute>
						<ProjectList />
					</InRoute>
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortProjectList: Story = {
	render: () => (
		<Frame width={300}>
			<WithSync port projects={PROJECTS} sessions={SESSIONS}>
				<div className="sidebar" style={{ width: '100%', height: '100%' }}>
					<Island component={ProjectListDemo} props={{}} />
				</div>
			</WithSync>
		</Frame>
	),
}

export const ReactProjectListEmpty: Story = {
	render: () => (
		<Frame width={300}>
			<WithSync>
				<div className="sidebar" style={{ width: '100%', height: '100%' }}>
					<InRoute>
						<ProjectList />
					</InRoute>
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortProjectListEmpty: Story = {
	render: () => (
		<Frame width={300}>
			<WithSync port>
				<div className="sidebar" style={{ width: '100%', height: '100%' }}>
					<Island component={ProjectListDemo} props={{}} />
				</div>
			</WithSync>
		</Frame>
	),
}

// -- Prose -------------------------------------------------------------------------------------------------------------

export const ReactProse: Story = {
	render: () => (
		<Frame width={640} height={900}>
			<WithSync>
				<Prose text={PROSE_TEXT} />
			</WithSync>
		</Frame>
	),
}
export const PortProse: Story = {
	render: () => (
		<Frame width={640} height={900}>
			<WithSync port>
				<Island component={ProseDemo} props={{ text: PROSE_TEXT }} />
			</WithSync>
		</Frame>
	),
}

// -- Composer ----------------------------------------------------------------------------------------------------------

const noop = () => {}

function ReactComposerDemo({ variant }: { variant: ComposerVariant }) {
	const [value, setValue] = useState(COMPOSER_TEXT[variant])
	const running = variant === 'running'
	return (
		<Composer
			value={value}
			onChange={setValue}
			onSubmit={noop}
			onStop={running ? noop : undefined}
			onInterruptAndSend={running ? noop : undefined}
			placeholder="Ask the agent to do anything"
			running={running}
			settings={COMPOSER_SETTINGS}
			onSettingsChange={noop}
			catalog={COMPOSER_CATALOG}
			chip={variant === 'chip' ? { label: 'Denying the command', onClear: noop } : undefined}
			attachments={
				variant === 'attachments'
					? {
							files: COMPOSER_ATTACHMENTS,
							add: noop,
							retry: noop,
							remove: noop,
							clear: noop,
							blocked: true,
							metadata: [],
						}
					: undefined
			}
		>
			<div className="muted">Above the input</div>
		</Composer>
	)
}

const reactComposer = (variant: ComposerVariant): Story => ({
	render: () => (
		<Frame width={640} height={260}>
			<WithSync>
				<div style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
					<ReactComposerDemo variant={variant} />
				</div>
			</WithSync>
		</Frame>
	),
})
const portComposer = (variant: ComposerVariant): Story => ({
	render: () => (
		<Frame width={640} height={260}>
			<WithSync port>
				<div style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
					<Island component={ComposerDemo} props={{ variant }} />
				</div>
			</WithSync>
		</Frame>
	),
})

export const ReactComposerEmpty = reactComposer('empty')
export const PortComposerEmpty = portComposer('empty')
export const ReactComposerTyped = reactComposer('typed')
export const PortComposerTyped = portComposer('typed')
export const ReactComposerRunning = reactComposer('running')
export const PortComposerRunning = portComposer('running')
export const ReactComposerChip = reactComposer('chip')
export const PortComposerChip = portComposer('chip')
export const ReactComposerAttachments = reactComposer('attachments')
export const PortComposerAttachments = portComposer('attachments')
