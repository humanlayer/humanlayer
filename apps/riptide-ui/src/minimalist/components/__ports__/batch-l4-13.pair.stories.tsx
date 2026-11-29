import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react'
import { createCollection } from '@tanstack/db'
import { type ReactNode, useRef, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { useMountEffect } from '@/hooks/useMountEffect'
import {
	ArchivedSettingsPage,
	GeneralSettingsPage,
	GitSettingsPage,
	ProjectsOptInPage,
	ShortcutsSettingsPage,
} from '@/minimalist/components/SettingsPages'
import { ShipActions } from '@/minimalist/components/ShipActions'
import { WiredTaskDetails } from '@/minimalist/components/TaskDetails'
import { MinimalistPortalContext } from '@/minimalist/lib/portal'
import { UiProvider } from '@/minimalist/lib/ui-state'
import '@/minimalist/styles.css'

import {
	ReactArchivedSettingsPage,
	ReactGeneralSettingsPage,
	ReactGitSettingsPage,
	ReactProjectsOptInPage,
	ReactShortcutsSettingsPage,
} from './ReactSettingsPages.reference'
import { ReactShipActions } from './ReactShipActions.reference'
import { ReactWiredTaskDetails } from './ReactTaskDetails.reference'

const meta = { title: 'Ports/BatchL413', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

// The scripted scenes change settings (the theme, the send key, the draft switch) and the browser keeps them for the next
// story: every story starts from the defaults, so a React story and its port twin see the same page.
const resetPreferences = () => {
	try {
		localStorage.removeItem('hl-min-theme')
		localStorage.removeItem('hl-min-git')
	} catch {
		// Without storage nothing carries over.
	}
	useSettingsStore.setState({
		sendMessageKeybinding: 'mod+enter',
		defaultEditor: 'code',
		notificationSoundsEnabled: true,
		preferBatchQueueDelivery: true,
	})
	return true
}

const Frame = ({ children, height = 420 }: { children: ReactNode; height?: number }) => {
	const [portal, setPortal] = useState<HTMLDivElement | null>(null)
	useState(resetPreferences)
	return (
		<div className="minimalist-ui" style={{ width: 640, height, position: 'relative' }}>
			<MinimalistPortalContext.Provider value={portal}>
				<UiProvider>{children}</UiProvider>
			</MinimalistPortalContext.Provider>
			<div ref={setPortal} />
		</div>
	)
}

// Clicks the button the selector names once the tree has drawn, in the React and the port stories alike, so the menu is in the shot.
function OpenOnMount({ children, selector }: { children: ReactNode; selector: string }) {
	const host = useRef<HTMLDivElement>(null)
	useMountEffect(() => {
		const timer = setTimeout(() => host.current?.querySelector<HTMLElement>(selector)?.click(), 300)
		return () => clearTimeout(timer)
	})
	return (
		<div ref={host} style={{ paddingTop: 20 }}>
			{children}
		</div>
	)
}

const collectionOf = <Row extends { id: string }>(rows: Row[]) =>
	createCollection<Row, string>({
		id: `batch-l4-13-${crypto.randomUUID()}`,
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
		id: 't1',
		name: 'Fix the flaky test',
		workspace_id: null,
		project_id: null,
		organization_id: 'org',
		resource_owner_user_id: 'owner-user',
		created_by: 'owner-user',
		created_at: 1_700_000_000_000n,
		updated_at: 1_700_000_000_000n,
		default_working_directory: '/Users/me/code/humanlayer/apps/riptide-ui',
		workspace_state: { repos: [{ primary: true, branch: 'rpi/fix-flaky-test' }] },
		ticket_id: 'ENG-1234',
		ticket_url: 'https://linear.app/humanlayer/issue/ENG-1234',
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

const sessionRows = [
	{
		id: 's1',
		task_id: 't1',
		status: 'idle',
		archived: false,
		host_id: 'vm',
		created_by: 'owner-user',
		resource_owner_user_id: 'owner-user',
		created_at: 1_700_000_000_000n,
		last_activity_at: 1_700_000_000_000n,
		updated_at: 1_700_000_000_000n,
		labels: [],
		title: null,
		summary: null,
		working_directory: '/Users/me/code/humanlayer',
	},
	{
		id: 's2',
		task_id: 't1',
		status: 'idle',
		archived: false,
		host_id: 'vm',
		created_by: 'teammate-user',
		resource_owner_user_id: 'owner-user',
		created_at: 1_700_000_100_000n,
		last_activity_at: 1_700_000_100_000n,
		updated_at: 1_700_000_100_000n,
		labels: [],
		title: null,
		summary: null,
		working_directory: '/Users/me/code/humanlayer',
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
		last_seen: BigInt(Date.now()),
	},
]

const commentRows = [{ id: 'c1', task_id: 't1', created_by_user_id: 'commenter-user' }]

// What these components read of the sync context: a task with two sessions, a host and a comment; no sign-in.
const useStagedSync = () => {
	const [sync] = useState(() => ({
		tasksCollection: collectionOf(taskRows),
		sessionsCollection: collectionOf(sessionRows),
		onlineHostsCollection: collectionOf(hostRows),
		artifactCommentsCollection: collectionOf(commentRows),
		diffCommentsCollection: collectionOf([] as { id: string }[]),
		taskOrganizationAclsCollection: collectionOf([] as { id: string }[]),
		taskUserAclsCollection: collectionOf([] as { id: string }[]),
		taskUserSettingsCollection: collectionOf([] as { id: string }[]),
		eventsCollection: collectionOf([] as { id: string }[]),
		approvalsCollection: collectionOf([] as { id: string }[]),
		queuedMessagesCollection: collectionOf([] as { id: string }[]),
	}))
	return sync
}

function WithSync({ children, port = false }: { children: ReactNode; port?: boolean }) {
	const sync = useStagedSync()
	const internal = { confirmTx: { sessions: () => Promise.resolve() } }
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

const Settings = ({ children }: { children: ReactNode }) => (
	<div className="settings-page">
		<div className="inner">{children}</div>
	</div>
)

// ShipActions: the adapter is the port, the reference is the React original.
export const ReactShip: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<div className="phead review-head">
					<span className="sp" />
					<ReactShipActions sessionId="s1" />
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortShip: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<div className="phead review-head">
					<span className="sp" />
					<ShipActions sessionId="s1" />
				</div>
			</WithSync>
		</Frame>
	),
}
export const ReactShipCommitOpen: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<OpenOnMount selector=".ship > button:first-of-type">
					<div className="phead review-head">
						<span className="sp" />
						<ReactShipActions sessionId="s1" />
					</div>
				</OpenOnMount>
			</WithSync>
		</Frame>
	),
}
export const PortShipCommitOpen: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<OpenOnMount selector=".ship > button:first-of-type">
					<div className="phead review-head">
						<span className="sp" />
						<ShipActions sessionId="s1" />
					</div>
				</OpenOnMount>
			</WithSync>
		</Frame>
	),
}
export const ReactShipPullRequestOpen: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<OpenOnMount selector=".ship > button:nth-of-type(2)">
					<div className="phead review-head">
						<span className="sp" />
						<ReactShipActions sessionId="s1" />
					</div>
				</OpenOnMount>
			</WithSync>
		</Frame>
	),
}
export const PortShipPullRequestOpen: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<OpenOnMount selector=".ship > button:nth-of-type(2)">
					<div className="phead review-head">
						<span className="sp" />
						<ShipActions sessionId="s1" />
					</div>
				</OpenOnMount>
			</WithSync>
		</Frame>
	),
}

// TaskDetails.
export const ReactDetails: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<aside className="task-nav" style={{ width: 280 }}>
					<ReactWiredTaskDetails taskId="t1" />
				</aside>
			</WithSync>
		</Frame>
	),
}
export const PortDetails: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<aside className="task-nav" style={{ width: 280 }}>
					<WiredTaskDetails taskId="t1" />
				</aside>
			</WithSync>
		</Frame>
	),
}

// Settings pages.
export const ReactGeneral: Story = {
	render: () => (
		<Frame height={1000}>
			<WithSync>
				<Settings>
					<ReactGeneralSettingsPage />
				</Settings>
			</WithSync>
		</Frame>
	),
}
export const PortGeneral: Story = {
	render: () => (
		<Frame height={1000}>
			<WithSync port>
				<Settings>
					<GeneralSettingsPage />
				</Settings>
			</WithSync>
		</Frame>
	),
}
export const ReactGit: Story = {
	render: () => (
		<Frame height={900}>
			<WithSync>
				<Settings>
					<ReactGitSettingsPage />
				</Settings>
			</WithSync>
		</Frame>
	),
}
export const PortGit: Story = {
	render: () => (
		<Frame height={900}>
			<WithSync port>
				<Settings>
					<GitSettingsPage />
				</Settings>
			</WithSync>
		</Frame>
	),
}
export const ReactShortcuts: Story = {
	render: () => (
		<Frame height={1700}>
			<WithSync>
				<Settings>
					<ReactShortcutsSettingsPage />
				</Settings>
			</WithSync>
		</Frame>
	),
}
export const PortShortcuts: Story = {
	render: () => (
		<Frame height={1700}>
			<WithSync port>
				<Settings>
					<ShortcutsSettingsPage />
				</Settings>
			</WithSync>
		</Frame>
	),
}
// Nobody is signed in here, so the tree is empty and both draw the empty state.
export const ReactArchived: Story = {
	render: () => (
		<Frame height={200}>
			<WithSync>
				<Settings>
					<ReactArchivedSettingsPage />
				</Settings>
			</WithSync>
		</Frame>
	),
}
export const PortArchived: Story = {
	render: () => (
		<Frame height={200}>
			<WithSync port>
				<Settings>
					<ArchivedSettingsPage />
				</Settings>
			</WithSync>
		</Frame>
	),
}
export const ReactProjectsOptIn: Story = {
	render: () => (
		<Frame height={300}>
			<WithSync>
				<Settings>
					<ReactProjectsOptInPage />
				</Settings>
			</WithSync>
		</Frame>
	),
}
export const PortProjectsOptIn: Story = {
	render: () => (
		<Frame height={300}>
			<WithSync port>
				<Settings>
					<ProjectsOptInPage />
				</Settings>
			</WithSync>
		</Frame>
	),
}
