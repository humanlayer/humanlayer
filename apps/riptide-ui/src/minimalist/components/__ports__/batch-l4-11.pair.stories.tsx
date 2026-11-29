import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react'
import { createCollection } from '@tanstack/db'
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	RouterProvider,
} from '@tanstack/react-router'
import { type ReactNode, useRef, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useMountEffect } from '@/hooks/useMountEffect'
import type { NotificationRow } from '@/lib/notifications/notification-row'
import { AccountMenu } from '@/minimalist/components/AccountMenu'
import { AddProjectPage } from '@/minimalist/components/AddProjectPage'
import { AttentionList } from '@/minimalist/components/AttentionList'
import { ChapterMenu } from '@/minimalist/components/ChapterMenu'
import { EnvironmentMenu } from '@/minimalist/components/EnvironmentMenu'
import { DirectoryMenu, HostIcon, HostMenu, TargetMenu } from '@/minimalist/components/LaunchMenus'
import type { HostView } from '@/minimalist/lib/data'
import { MinimalistPortalContext } from '@/minimalist/lib/portal'
import { UiProvider } from '@/minimalist/lib/ui-state'
import '@/minimalist/styles.css'

import { AttentionList as AttentionListPort } from '../AttentionList.ui'
import { ChapterMenu as ChapterMenuPort } from '../ChapterMenu.ui'
import {
	DirectoryMenu as DirectoryMenuPort,
	HostMenu as HostMenuPort,
	TargetMenu as TargetMenuPort,
} from '../LaunchMenus.ui'
import { ReactAccountMenu } from './ReactAccountMenu.reference'
import { ReactAddProjectPage } from './ReactAddProjectPage.reference'
import { ReactEnvironmentMenu } from './ReactEnvironmentMenu.reference'
import { HostIconDemo } from './batch-l4-11.pair.ui'

const meta = { title: 'Ports/BatchL411', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const Frame = ({ children, height = 420 }: { children: ReactNode; height?: number }) => {
	const [portal, setPortal] = useState<HTMLDivElement | null>(null)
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
		<div ref={host} style={{ paddingTop: 260 }}>
			{children}
		</div>
	)
}

const collectionOf = <Row extends { id: string }>(rows: Row[]) =>
	createCollection<Row, string>({
		id: `batch-l4-11-${crypto.randomUUID()}`,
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

const sessionRow = (id: string, label: string, createdAt: bigint) => ({
	id,
	task_id: 't1',
	status: 'idle',
	archived: false,
	created_at: createdAt,
	labels: [{ name: label }],
	title: null,
	summary: null,
	working_directory: '/home/me/app',
})

const sessionRows = [sessionRow('s1', 'rpi:research', 1_700_000_000_000n), sessionRow('s2', 'rpi:plan', 1_700_000_100_000n)]

const taskRows = [
	{
		id: 't1',
		name: 'Fix the flaky test',
		workspace_id: null,
		project_id: null,
		workspace_state: { repos: [{ primary: true, branch: 'rpi/fix-flaky-test' }] },
	},
]

// What these components read of the sync context: a task with two sessions, and no hosts.
const useStagedSync = () => {
	const [sync] = useState(() => ({
		sessionsCollection: collectionOf(sessionRows),
		tasksCollection: collectionOf(taskRows),
		onlineHostsCollection: collectionOf([] as { id: string }[]),
		eventsCollection: collectionOf([]),
		approvalsCollection: collectionOf([]),
		queuedMessagesCollection: collectionOf([]),
		taskUserSettingsCollection: collectionOf([]),
		taskWorkspaceSetupForHostCollection: collectionOf([]),
		artifactsMetadataCollection: collectionOf([]),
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

// SAFETY: a story: the menus read only these fields of a session.
const session = sessionRow('s1', 'rpi:research', 1_700_000_000_000n) as never
// SAFETY: a story: the menus read only these fields of a host.
const host = {
	host: { host_id: 'vm', distribution: 'cli', daemon_version: '1.2.3' },
	name: 'vm',
	online: true,
	stale: false,
	lastSeen: 0,
	local: false,
} as unknown as HostView

// AccountMenu: the adapter is the port, the reference is the React original.
export const ReactAccount: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<ReactAccountMenu />
			</WithSync>
		</Frame>
	),
}
export const PortAccount: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<AccountMenu />
			</WithSync>
		</Frame>
	),
}
export const ReactAccountOpen: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<OpenOnMount selector="button.me">
					<ReactAccountMenu />
				</OpenOnMount>
			</WithSync>
		</Frame>
	),
}
export const PortAccountOpen: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<OpenOnMount selector="button.me">
					<AccountMenu />
				</OpenOnMount>
			</WithSync>
		</Frame>
	),
}

// EnvironmentMenu.
export const ReactEnvironment: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<div className="titlebar">
					<ReactEnvironmentMenu session={session} host={host} />
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortEnvironment: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<div className="titlebar">
					<EnvironmentMenu session={session} host={host} />
				</div>
			</WithSync>
		</Frame>
	),
}
export const ReactEnvironmentOpen: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<OpenOnMount selector="button.env-chip">
					<ReactEnvironmentMenu session={session} host={host} />
				</OpenOnMount>
			</WithSync>
		</Frame>
	),
}
export const PortEnvironmentOpen: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<OpenOnMount selector="button.env-chip">
					<EnvironmentMenu session={session} host={host} />
				</OpenOnMount>
			</WithSync>
		</Frame>
	),
}
export const ReactEnvironmentOffline: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<div className="titlebar">
					<ReactEnvironmentMenu session={session} host={{ ...host, online: false }} />
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortEnvironmentOffline: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<div className="titlebar">
					<EnvironmentMenu session={session} host={{ ...host, online: false }} />
				</div>
			</WithSync>
		</Frame>
	),
}

// AddProjectPage.
export const ReactAddProject: Story = {
	render: () => (
		<Frame height={760}>
			<WithSync>
				<div className="settings-page">
					<div className="inner">
						<ReactAddProjectPage />
					</div>
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortAddProject: Story = {
	render: () => (
		<Frame height={760}>
			<WithSync port>
				<div className="settings-page">
					<div className="inner">
						<AddProjectPage />
					</div>
				</div>
			</WithSync>
		</Frame>
	),
}

// ChapterMenu: the React file stays, so the story pairs it with its port.
export const ReactChapter: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<div className="titlebar">
					<ChapterMenu session={session} />
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortChapter: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<div className="titlebar">
					<Island component={ChapterMenuPort} props={{ session }} />
				</div>
			</WithSync>
		</Frame>
	),
}
export const ReactChapterOpen: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<OpenOnMount selector="button.chapter">
					<ChapterMenu session={session} />
				</OpenOnMount>
			</WithSync>
		</Frame>
	),
}
export const PortChapterOpen: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<OpenOnMount selector="button.chapter">
					<Island component={ChapterMenuPort} props={{ session }} />
				</OpenOnMount>
			</WithSync>
		</Frame>
	),
}

// AttentionList. The React list reads the route's matches, which the Storybook stub router does not provide.
function WithRouter({ children }: { children: ReactNode }) {
	const [router] = useState(() => {
		const root = createRootRoute({ component: () => <>{children}</> })
		const index = createRoute({ getParentRoute: () => root, path: '/' })
		const task = createRoute({ getParentRoute: () => root, path: '/tasks/$taskId' })
		return createRouter({
			routeTree: root.addChildren([index, task]),
			history: createMemoryHistory({ initialEntries: ['/'] }),
		})
	})
	return <RouterProvider router={router} />
}

const KINDS = ['ready_for_input', 'approval', 'session_failed', 'prompt_invite'] as const
const rows: NotificationRow[] = KINDS.map((kind, index) => ({
	key: `${kind}:id`,
	kind,
	at: 1_700_000_000_000 - index * 60_000,
	actors: index === 3 ? [{ guestName: 'Sam' }] : [{ agent: true }],
	count: 1,
	subject: `Subject ${index}`,
	taskName: 'Fix the flaky test',
	detail: `Detail ${index}`,
	destination: { kind: 'session', sessionId: `session-${index}` },
	dismissible: kind !== 'approval',
}))
export const ReactAttention: Story = {
	render: () => (
		<Frame height={520}>
			<WithSync>
				<div className="sidebar" style={{ width: 300 }}>
					<div className="list">
						<WithRouter>
							<AttentionList rows={rows} synced openNotification={() => {}} dismissNotification={() => false} />
						</WithRouter>
					</div>
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortAttention: Story = {
	render: () => (
		<Frame height={520}>
			<WithSync port>
				<div className="sidebar" style={{ width: 300 }}>
					<div className="list">
						<Island component={AttentionListPort} props={{ rows, synced: true }} />
					</div>
				</div>
			</WithSync>
		</Frame>
	),
}
export const ReactAttentionEmpty: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<div className="sidebar" style={{ width: 300 }}>
					<div className="list">
						<WithRouter>
							<AttentionList rows={[]} synced openNotification={() => {}} dismissNotification={() => false} />
						</WithRouter>
					</div>
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortAttentionEmpty: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<div className="sidebar" style={{ width: 300 }}>
					<div className="list">
						<Island component={AttentionListPort} props={{ rows: [], synced: true }} />
					</div>
				</div>
			</WithSync>
		</Frame>
	),
}

// LaunchMenus: the React menus take the anchor's ref, the ports its id. Both open on the button below.
function ReactMenu({ which }: { which: 'target' | 'directory' | 'host' }) {
	const anchor = useRef<HTMLButtonElement>(null)
	const props = { anchor, open: true, onClose: () => {} }
	return (
		<div style={{ paddingTop: 280 }}>
			<button type="button" ref={anchor} className="btn">
				Anchor
			</button>
			{which === 'target' ? <TargetMenu {...props} host={host} target={null} onPick={() => {}} /> : null}
			{which === 'directory' ? <DirectoryMenu {...props} host={host} selected={null} onPick={() => {}} /> : null}
			{which === 'host' ? <HostMenu {...props} selectedId="vm" onPick={() => {}} /> : null}
		</div>
	)
}
function PortMenu({ which }: { which: 'target' | 'directory' | 'host' }) {
	const props = { anchorId: 'launch-anchor', open: true }
	return (
		<div style={{ paddingTop: 280 }}>
			<button type="button" id="launch-anchor" className="btn">
				Anchor
			</button>
			{which === 'target' ? (
				<Island component={TargetMenuPort} props={{ ...props, host, target: null }} />
			) : null}
			{which === 'directory' ? (
				<Island component={DirectoryMenuPort} props={{ ...props, host, selected: null }} />
			) : null}
			{which === 'host' ? <Island component={HostMenuPort} props={{ ...props, selectedId: 'vm' }} /> : null}
		</div>
	)
}
export const ReactLaunchTarget: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<ReactMenu which="target" />
			</WithSync>
		</Frame>
	),
}
export const PortLaunchTarget: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<PortMenu which="target" />
			</WithSync>
		</Frame>
	),
}
export const ReactLaunchDirectory: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<ReactMenu which="directory" />
			</WithSync>
		</Frame>
	),
}
export const PortLaunchDirectory: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<PortMenu which="directory" />
			</WithSync>
		</Frame>
	),
}
export const ReactLaunchHost: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<ReactMenu which="host" />
			</WithSync>
		</Frame>
	),
}
export const PortLaunchHost: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<PortMenu which="host" />
			</WithSync>
		</Frame>
	),
}
export const ReactHostIcon: Story = {
	render: () => (
		<Frame height={120}>
			<div>
				<HostIcon host={host} />
				<HostIcon host={null} />
			</div>
		</Frame>
	),
}
export const PortHostIcon: Story = {
	render: () => (
		<Frame height={120}>
			<Island component={HostIconDemo} props={{}} />
		</Frame>
	),
}
