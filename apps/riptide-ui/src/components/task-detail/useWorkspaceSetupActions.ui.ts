import type { TaskWorkspaceSetupForHost } from '@humanlayer/db/tables/task-workspace-setup-for-host'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect } from 'effect'
import { toast } from 'sonner'

import { createWorkspaceSetupActions } from '@/actions/workspace-setup'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { readApi } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'

export function buildDiagnosticPrompt(taskName: string, row: TaskWorkspaceSetupForHost): string {
	const error = row.error
	if (!error) return `Inspect workspace setup for task "${taskName}" and report any problems.`
	return [
		`Diagnose the workspace setup failure for task "${taskName}".`,
		`Host: ${row.host_id}`,
		`Repository: ${error.localPath}`,
		`Stage: ${error.stage}`,
		`Message: ${error.message}`,
		error.command ? `Command: ${error.command}` : null,
		error.exitCode !== undefined ? `Exit code: ${error.exitCode}` : null,
		error.stderr ? `Stderr:\n${error.stderr}` : null,
		'Inspect the repository and workspace configuration, explain the cause, and propose the smallest safe fix.',
	]
		.filter(Boolean)
		.join('\n')
}

// `useWorkspaceSetupActions({ taskId, taskName, row })` as Command bodies. The owner's Model holds
// `busyAction: 'retry' | 'skip' | 'updateRepositoryDirectory' | null`: set it in `update` before it returns the Command,
// and clear it in the update that handles the Command's result (the hook's `finally`). `retry`, `skip` and
// `updateRepositoryDirectory` never fail: a rejected write toasts, as the hook did. `row` is the owner's current row.

export type WorkspaceSetupBusyAction = 'retry' | 'skip' | 'updateRepositoryDirectory'

const workspaceSetupActions = () => {
	const sync = readBridge(SyncBridge)
	const syncInternal = readBridge(SyncInternalBridge)
	if (sync === null || syncInternal === null) {
		throw new Error('useSync must be used within a SyncProvider')
	}
	return createWorkspaceSetupActions(
		sync.taskWorkspaceSetupForHostCollection,
		readApi().client.workspaceSetup,
		syncInternal.confirmTx.workspaceSetup,
	)
}

// Resolves to whether the write persisted, after toasting the outcome.
const persisted = (
	write: () => PromiseLike<unknown>,
	messages: { readonly success: string; readonly failure: string },
): Effect.Effect<boolean> =>
	Effect.tryPromise(write).pipe(
		Effect.match({
			onSuccess: () => {
				toast.success(messages.success)
				return true
			},
			onFailure: () => {
				toast.error(messages.failure)
				return false
			},
		}),
	)

export const retryWorkspaceSetup = (input: {
	readonly taskId: string
	readonly row: TaskWorkspaceSetupForHost | null
}): Effect.Effect<void> =>
	Effect.suspend(() => {
		const { taskId, row } = input
		if (!row?.error) {
			return Effect.void
		}
		const { localPath, stage } = row.error
		return persisted(
			() =>
				workspaceSetupActions().retry({ rowId: row.id, taskId, hostId: row.host_id, localPath, stage })
					.isPersisted.promise,
			{ success: 'Workspace setup retry requested', failure: 'Could not retry workspace setup' },
		).pipe(Effect.asVoid)
	})

export const skipWorkspaceSetupStep = (input: {
	readonly taskId: string
	readonly row: TaskWorkspaceSetupForHost | null
}): Effect.Effect<void> =>
	Effect.suspend(() => {
		const { taskId, row } = input
		if (!row?.error) {
			return Effect.void
		}
		const { localPath, stage } = row.error
		if (stage !== 'copy_globs' && stage !== 'setup_command') {
			return Effect.void
		}
		return persisted(
			() =>
				workspaceSetupActions().skip({ rowId: row.id, taskId, hostId: row.host_id, localPath, stage })
					.isPersisted.promise,
			{ success: 'Workspace setup step skipped', failure: 'Could not skip workspace setup step' },
		).pipe(Effect.asVoid)
	})

export const diagnoseWorkspaceSetup = (input: {
	readonly taskId: string
	readonly taskName: string
	readonly row: TaskWorkspaceSetupForHost | null
}): Effect.Effect<void> => {
	const { taskId, taskName, row } = input
	if (!row) {
		return Effect.void
	}
	return navigate({
		to: '/sessions/draft',
		search: {
			taskId,
			title: `Diagnose workspace setup: ${taskName}`,
			prompt: buildDiagnosticPrompt(taskName, row),
		},
	})
}

// Resolves to whether the location was updated, as the hook's promise did (false for no row).
export const updateWorkspaceRepositoryDirectory = (input: {
	readonly taskId: string
	readonly row: TaskWorkspaceSetupForHost | null
	readonly repositoryDirectory: string
}): Effect.Effect<boolean> =>
	Effect.suspend(() => {
		const { taskId, row, repositoryDirectory } = input
		if (!row) {
			return Effect.succeed(false)
		}
		return persisted(
			() =>
				workspaceSetupActions().updateRepositoryDirectory({
					rowId: row.id,
					taskId,
					hostId: row.host_id,
					repositoryDirectory,
					expectedUpdatedAt: row.updated_at.toString(),
				}).isPersisted.promise,
			{
				success: 'Repository location updated; workspace setup will retry automatically',
				failure: 'Could not update the repository location',
			},
		)
	})
