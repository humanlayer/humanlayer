import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { TaskWorkspaceSetupForHost } from '@humanlayer/db/tables/task-workspace-setup-for-host'
import type { WorkspaceSpec } from '@humanlayer/schemas/effect/workspace'
import type { Meta, StoryObj } from '@storybook/react'
import { fn } from 'storybook/test'

import { WorkspaceSetupCard } from '../WorkspaceSetupCard'
import { WorkspaceSetupStrip } from '../WorkspaceSetupStrip'
import { WorkspaceSetupPairDemo } from './workspace-setup.pair.ui'

const now = 1_700_000_000_000
const workspaceSpec: WorkspaceSpec = {
	specVersion: 1,
	directory: '~/src/app',
	workspaceBaseDirectory: '~/wt/eng-1234-queue-backpressure',
	setupBlocksFirstSession: false,
	repos: [
		{
			localPath: '.',
			targetPath: '~/wt/eng-1234-queue-backpressure/app',
			branch: 'eng-1234',
			sourceRef: 'main',
			setupCommand: 'bun install',
			copyGlobs: ['.env'],
			primary: true,
		},
		{
			localPath: '../api',
			targetPath: '~/wt/eng-1234-queue-backpressure/api',
			branch: 'eng-1234',
			sourceRef: 'main',
			setupCommand: 'bun run build',
			copyGlobs: ['.env'],
			primary: false,
		},
	],
}

const baseRow: TaskWorkspaceSetupForHost = {
	id: '019f7de8-0240-7000-8000-000000000001',
	task_id: '019f7de8-0240-7000-8000-000000000002',
	organization_id: '019f7de8-0240-7000-8000-000000000003',
	host_id: 'local-mac',
	status: 'setup_command',
	workspace_setup_state: {
		specVersion: 1,
		startedAt: now - 42_000,
		repos: [
			{
				localPath: '.',
				status: 'done',
				preflight: { resolvedSourceCommit: 'a11ce123' },
				worktree: { targetPath: '~/wt/eng-1234-queue-backpressure/app' },
				copyGlobs: { filesCopied: ['.env'] },
				setupCommand: { command: 'bun install', exitCode: 0 },
			},
			{
				localPath: '../api',
				status: 'setup_command',
				preflight: { resolvedSourceCommit: 'b22ef456' },
				worktree: { targetPath: '~/wt/eng-1234-queue-backpressure/api' },
				copyGlobs: { filesCopied: ['.env'] },
			},
		],
	},
	error: null,
	created_at: BigInt(now - 42_000),
	updated_at: BigInt(now),
}

const failedRow: TaskWorkspaceSetupForHost = {
	...baseRow,
	error: {
		localPath: '../api',
		stage: 'setup_command',
		message: 'Dependency install failed',
		command: 'bun install',
		exitCode: 1,
		stderr: 'error: lockfile is out of date',
	},
}

const preflightRow: TaskWorkspaceSetupForHost = {
	...baseRow,
	status: 'preflight',
	workspace_setup_state: {
		...baseRow.workspace_setup_state,
		repos: [{ localPath: '.', status: 'preflight' }],
	},
	error: { localPath: '.', stage: 'preflight', message: 'Repository directory not found' },
}

const queuedRow: TaskWorkspaceSetupForHost = {
	...baseRow,
	status: 'setup_requested',
	workspace_setup_state: {
		...baseRow.workspace_setup_state,
		repos: [{ localPath: '.', status: 'setup_requested' }],
	},
}

const doneRow: TaskWorkspaceSetupForHost = {
	...baseRow,
	status: 'done',
	workspace_setup_state: {
		...baseRow.workspace_setup_state,
		finishedAt: now,
		repos: baseRow.workspace_setup_state.repos.map((repo) => ({ ...repo, status: 'done' as const })),
		acceptedSkips: [
			{
				localPath: '../api',
				stage: 'setup_command',
				skippedByUserId: 'user-1',
				skippedAt: now,
				errorMessage: 'Optional tool was unavailable',
			},
		],
	},
}

const emptyRow: TaskWorkspaceSetupForHost = {
	...baseRow,
	status: 'done',
	workspace_setup_state: { specVersion: 1, startedAt: now - 200, finishedAt: now, repos: [] },
}

const meta = { title: 'Ports/WorkspaceSetup', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const reactCard = (row: TaskWorkspaceSetupForHost, hasSession: boolean, blocks: boolean) => (
	<WorkspaceSetupCard
		row={row}
		hostName="Kyle's Mac"
		workspaceSpec={workspaceSpec}
		hasSession={hasSession}
		setupBlocksFirstSession={blocks}
		onRetry={fn()}
		onSkip={fn()}
		onDiagnose={fn()}
		onChangeRepositoryDirectory={fn()}
	/>
)
const portCard = (row: TaskWorkspaceSetupForHost, hasSession: boolean, blocks: boolean) => (
	<Island
		component={WorkspaceSetupPairDemo}
		props={{ kind: 'card', row, workspaceSpec, hasSession, setupBlocksFirstSession: blocks }}
	/>
)
const portStrip = (embedded: boolean) => (
	<Island
		component={WorkspaceSetupPairDemo}
		props={{
			kind: embedded ? 'stripEmbedded' : 'strip',
			row: doneRow,
			workspaceSpec,
			hasSession: true,
			setupBlocksFirstSession: false,
		}}
	/>
)

export const ReactRunning: Story = { render: () => reactCard(baseRow, true, false) }
export const PortRunning: Story = { render: () => portCard(baseRow, true, false) }
export const ReactNoSession: Story = { render: () => reactCard(queuedRow, false, false) }
export const PortNoSession: Story = { render: () => portCard(queuedRow, false, false) }
export const ReactBlocking: Story = { render: () => reactCard(baseRow, true, true) }
export const PortBlocking: Story = { render: () => portCard(baseRow, true, true) }
export const ReactFailedSetup: Story = { render: () => reactCard(failedRow, true, false) }
export const PortFailedSetup: Story = { render: () => portCard(failedRow, true, false) }
export const ReactFailedPreflight: Story = { render: () => reactCard(preflightRow, true, false) }
export const PortFailedPreflight: Story = { render: () => portCard(preflightRow, true, false) }
export const ReactDone: Story = { render: () => reactCard(doneRow, true, false) }
export const PortDone: Story = { render: () => portCard(doneRow, true, false) }
export const ReactEmpty: Story = { render: () => reactCard(emptyRow, true, false) }
export const PortEmpty: Story = { render: () => portCard(emptyRow, true, false) }
export const ReactStrip: Story = { render: () => <WorkspaceSetupStrip row={doneRow} elapsedMs={222_000} onViewWorkspace={fn()} /> }
export const PortStrip: Story = { render: () => portStrip(false) }
export const ReactStripEmbedded: Story = {
	render: () => <WorkspaceSetupStrip row={doneRow} elapsedMs={222_000} onViewWorkspace={fn()} embedded />,
}
export const PortStripEmbedded: Story = { render: () => portStrip(true) }
