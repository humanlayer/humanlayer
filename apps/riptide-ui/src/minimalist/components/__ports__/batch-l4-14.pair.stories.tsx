import { Island } from '@humanlayer/ui/effect-ui/Island'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react'
import { createCollection } from '@tanstack/db'
import { type ReactNode, useRef, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useMountEffect } from '@/hooks/useMountEffect'
import { ArtifactRowMenu, SessionRowDialog, SessionRowMenu } from '@/minimalist/components/TaskNavMenus'
import { TaskWorkspaceSetup } from '@/minimalist/components/TaskWorkspaceSetup'
import { ThreadActions } from '@/minimalist/components/ThreadActions'
import { MinimalistPortalContext } from '@/minimalist/lib/portal'
import { UiProvider } from '@/minimalist/lib/ui-state'
import '@/minimalist/styles.css'

import {
	ArtifactRowMenuDemo,
	SessionRowDialogDemo,
	SessionRowMenuDemo,
	TaskWorkspaceSetupDemo,
	ThreadActionsDemo,
} from './batch-l4-14.pair.ui'

const meta = { title: 'Ports/BatchL414', parameters: { layout: 'padded' } } satisfies Meta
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
		<div ref={host} style={{ paddingTop: 20 }}>
			{children}
		</div>
	)
}

const collectionOf = <Row extends { id: string }>(rows: Row[]) =>
	createCollection<Row, string>({
		id: `batch-l4-14-${crypto.randomUUID()}`,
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

const taskRow = {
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
	workspace_spec: null,
	ticket_id: null,
	workflow_type: 'outline_only',
	worktree_timing: 'later',
	archived: false,
	is_draft: false,
	auto_advance_questions_to_research: true,
	auto_advance_research_to_design: false,
	auto_advance_plan_to_worktree: false,
	auto_advance_worktree_to_implementation: false,
	auto_advance_implementation_to_pr: false,
	slack_notifications_muted: false,
}

const sessionRow = {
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
	title: 'Look into the flaky test',
	summary: null,
	working_directory: '/Users/me/code/humanlayer',
	multiplayer_prompting_user_ids: null,
	multiplayer_prompting_started_at: null,
	multiplayer_prompting_expires_at: null,
}

const artifactRow = {
	id: 'a1',
	file_name: 'research.md',
	task_id: 't1',
	task_slug: 'fix-flaky-test',
	last_updated_at: 1_700_000_000_000n,
	resource_owner_user_id: 'owner-user',
	share_key: null,
	share_enabled: false,
	is_deleted: false,
}

// Nobody is signed in, so edit access comes from an organization ACL: the task's owner is not this viewer.
const orgAclRow = { id: 'acl1', task_id: 't1', permission_level: 'edit' }

const setupError = {
	stage: 'copy_globs',
	localPath: '/Users/me/code/humanlayer',
	command: 'cp .env worktree/.env',
	stderr: 'cp: .env: No such file or directory',
	message: 'Could not copy files',
	exitCode: 1,
}

const setupRows = [
	{ id: 'r1', task_id: 't1', host_id: 'vm', status: 'worktree', error: null, updated_at: 1_700_000_000_000n },
	{ id: 'r2', task_id: 't1', host_id: 'laptop', status: 'copy_globs', error: setupError, updated_at: 1_700_000_000_000n },
]

const setupView = {
	rows: setupRows,
	hosts: [
		{ hostId: 'vm', hostName: 'build-box' },
		{ hostId: 'laptop', hostName: 'laptop' },
	],
}

const useStagedSync = () => {
	const [sync] = useState(() => ({
		tasksCollection: collectionOf([taskRow]),
		sessionsCollection: collectionOf([sessionRow]),
		artifactsCollection: collectionOf([{ ...artifactRow, content: '# Research\n\nThe test races the clock.' }]),
		artifactsMetadataCollection: collectionOf([artifactRow]),
		taskOrganizationAclsCollection: collectionOf([orgAclRow]),
		taskUserAclsCollection: collectionOf([] as { id: string }[]),
		taskUserSettingsCollection: collectionOf([] as { id: string }[]),
		onlineHostsCollection: collectionOf([] as { id: string }[]),
		taskWorkspaceSetupForHostCollection: collectionOf([] as { id: string }[]),
		eventsCollection: collectionOf([] as { id: string }[]),
		approvalsCollection: collectionOf([] as { id: string }[]),
		queuedMessagesCollection: collectionOf([] as { id: string }[]),
	}))
	return sync
}

function WithSync({ children, port = false }: { children: ReactNode; port?: boolean }) {
	const sync = useStagedSync()
	const done = () => Promise.resolve()
	const internal = {
		confirmTx: { sessions: done, tasks: done, taskUserSettings: done, artifactsMetadata: done, workspaceSetup: done },
	}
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

// SAFETY: stories: the rows above carry the columns these components read.
const session = sessionRow as never
// SAFETY: as above.
const artifact = artifactRow as never
// SAFETY: as above.
const task = taskRow as never
// SAFETY: as above.
const setup = setupView as never

// The row's own button is the anchor in both: React takes a ref, the port an id.
function ReactAnchored({ children }: { children: (anchor: React.RefObject<HTMLButtonElement | null>) => ReactNode }) {
	const anchor = useRef<HTMLButtonElement>(null)
	return (
		<div>
			<button type="button" ref={anchor} className="btn">
				A session row
			</button>
			{children(anchor)}
		</div>
	)
}

function ReactArtifactAnchored({
	children,
}: {
	children: (anchor: React.RefObject<HTMLButtonElement | null>) => ReactNode
}) {
	const anchor = useRef<HTMLButtonElement>(null)
	return (
		<div>
			<button type="button" ref={anchor} className="btn">
				An artifact row
			</button>
			{children(anchor)}
		</div>
	)
}

export const ReactSessionMenu: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<ReactAnchored>
					{(anchor) => (
						<SessionRowMenu anchor={anchor} session={session} selected={false} onClose={() => {}} onDialog={() => {}} />
					)}
				</ReactAnchored>
			</WithSync>
		</Frame>
	),
}
export const PortSessionMenu: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<Island component={SessionRowMenuDemo} props={{ session, selected: false }} />
			</WithSync>
		</Frame>
	),
}

export const ReactArtifactMenu: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<ReactArtifactAnchored>
					{(anchor) => <ArtifactRowMenu anchor={anchor} artifact={artifact} onClose={() => {}} />}
				</ReactArtifactAnchored>
			</WithSync>
		</Frame>
	),
}
export const PortArtifactMenu: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<Island component={ArtifactRowMenuDemo} props={{ artifact }} />
			</WithSync>
		</Frame>
	),
}

export const ReactRenameDialog: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<SessionRowDialog dialog="rename" session={session} onClose={() => {}} />
			</WithSync>
		</Frame>
	),
}
export const PortRenameDialog: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<Island component={SessionRowDialogDemo} props={{ dialog: 'rename', session }} />
			</WithSync>
		</Frame>
	),
}

export const ReactThreadActions: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<div className="titlebar">
					<ThreadActions session={session} />
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortThreadActions: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<Island component={ThreadActionsDemo} props={{ session }} />
			</WithSync>
		</Frame>
	),
}
export const ReactThreadActionsOpen: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<OpenOnMount selector=".iconbtn">
					<div className="titlebar">
						<ThreadActions session={session} />
					</div>
				</OpenOnMount>
			</WithSync>
		</Frame>
	),
}
export const PortThreadActionsOpen: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<OpenOnMount selector=".iconbtn">
					<Island component={ThreadActionsDemo} props={{ session }} />
				</OpenOnMount>
			</WithSync>
		</Frame>
	),
}

export const ReactSetupRows: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<div style={{ padding: 20 }}>
					<TaskWorkspaceSetup task={task} setup={setup} waitingForWorkspace />
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortSetupRows: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<div style={{ padding: 20 }}>
					<Island component={TaskWorkspaceSetupDemo} props={{ task, setup, waitingForWorkspace: true }} />
				</div>
			</WithSync>
		</Frame>
	),
}
export const ReactSetupEmpty: Story = {
	render: () => (
		<Frame height={120}>
			<WithSync>
				<div style={{ padding: 20 }}>
					<TaskWorkspaceSetup
						task={task}
						// SAFETY: a story: no rows to read.
						setup={{ rows: [], hosts: [] } as never}
						waitingForWorkspace={false}
					/>
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortSetupEmpty: Story = {
	render: () => (
		<Frame height={120}>
			<WithSync port>
				<div style={{ padding: 20 }}>
					<Island
						component={TaskWorkspaceSetupDemo}
						// SAFETY: a story: no rows to read.
						props={{ task, setup: { rows: [], hosts: [] } as never, waitingForWorkspace: false }}
					/>
				</div>
			</WithSync>
		</Frame>
	),
}
