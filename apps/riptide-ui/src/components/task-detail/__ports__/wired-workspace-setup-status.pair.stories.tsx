import type { TaskWorkspaceSetupForHost } from '@humanlayer/db/tables/task-workspace-setup-for-host'
import type { WorkspaceSpec } from '@humanlayer/schemas/effect/workspace'
import { Button } from '@humanlayer/ui/components/button'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react'
import { Pencil } from 'lucide-react'
import { fn } from 'storybook/test'

import { deriveTaskWorkspaceSetupView } from '@/hooks/live-queries/useTaskWorkspaceSetup'

import { WiredWorkspaceSetupStatus } from '../WiredWorkspaceSetupStatus.ui'
import { WorkspaceSetupCard, WorkspaceSetupRepoDetails } from '../WorkspaceSetupCard'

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
	resolved_workspace_spec: workspaceSpec,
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

const setupOf = (row: TaskWorkspaceSetupForHost) =>
	deriveTaskWorkspaceSetupView({
		rows: [row],
		hosts: [{ host_id: 'local-mac', host_name: "Kyle's Mac", user_id: 'user-1' }],
		preferredHostId: 'local-mac',
		isReady: true,
	})

const meta = { title: 'Ports/WiredWorkspaceSetupStatus', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const portStatus = (row: TaskWorkspaceSetupForHost, extra: { localPath?: string; renderEditTrigger?: boolean }) => (
	<Island
		component={WiredWorkspaceSetupStatus}
		props={{
			taskId: row.task_id,
			taskName: 'Queue backpressure',
			setup: setupOf(row),
			workspaceSpec,
			hasSession: true,
			...extra,
		}}
	/>
)

export const ReactFailedCard: Story = {
	render: () => (
		<WorkspaceSetupCard
			row={failedRow}
			hostName="Kyle's Mac"
			workspaceSpec={workspaceSpec}
			hasSession
			setupBlocksFirstSession={false}
			busyAction={null}
			onRetry={fn()}
			onSkip={fn()}
			onDiagnose={fn()}
			onChangeRepositoryDirectory={fn()}
		/>
	),
}
export const PortFailedCard: Story = { render: () => portStatus(failedRow, {}) }

export const ReactFailedDetails: Story = {
	render: () => (
		<WorkspaceSetupRepoDetails
			row={failedRow}
			localPath="../api"
			workspaceSpec={workspaceSpec}
			busyAction={null}
			onRetry={fn()}
			onSkip={fn()}
			onDiagnose={fn()}
			onChangeRepositoryDirectory={fn()}
		/>
	),
}
export const PortFailedDetails: Story = { render: () => portStatus(failedRow, { localPath: '../api' }) }

export const ReactEditTrigger: Story = {
	render: () => (
		<Button variant="ghost" size="sm" className="h-7 shrink-0 px-2 text-[10px]" onClick={fn()} disabled={false}>
			<Pencil className="mr-1 size-3" /> Edit
		</Button>
	),
}
export const PortEditTrigger: Story = { render: () => portStatus(baseRow, { renderEditTrigger: true }) }
