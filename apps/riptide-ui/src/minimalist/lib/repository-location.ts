import type { Task } from '@humanlayer/db/tables/tasks'
import { deriveRepositoryPlacement, normalizePortablePath } from '@humanlayer/db/utils/repository-directory'
import type { WorkspaceSpec } from '@humanlayer/schemas/effect/workspace'

import { requiresRepositoryDirectoryForLaunch } from '@/lib/workspace-launch'

/**
 * A task with a workspace.json and worktrees made up front. Each host makes them from its own
 * checkout, so a host that has never set the task up needs to be told where that checkout is.
 */
export function worktreeSpec(task: Pick<Task, 'workspace_id' | 'worktree_timing' | 'workspace_spec'> | null) {
	if (!task || task.workspace_id || task.worktree_timing !== 'now') return null
	return task.workspace_spec ?? null
}

/**
 * Whether a session in this task on this host needs a repository location first: true when the
 * host has never set up the task's worktrees, as when someone else set the task up on their host.
 */
export function needsRepositoryLocation(
	task: Pick<Task, 'workspace_id' | 'worktree_timing' | 'workspace_spec'> | null,
	setupHostIds: { has(hostId: string): boolean },
	hostId: string | null,
): boolean {
	const spec = worktreeSpec(task)
	if (!spec || !hostId) return false
	return requiresRepositoryDirectoryForLaunch({
		worktreeTiming: 'now',
		workspaceSpec: spec,
		hasHostSetupRow: setupHostIds.has(hostId),
	})
}

/**
 * A typed repository location in the form the server stores, or null while it isn't an absolute
 * or home-relative path. A relative path would mean nothing to the host.
 */
export function repositoryLocation(input: string): string | null {
	if (!input.trim()) return null
	try {
		const path = normalizePortablePath(input)
		return path.startsWith('/') || path.startsWith('~') || /^[A-Z]:\//.test(path) ? path : null
	} catch {
		return null
	}
}

/**
 * Where the repository was for a spec: the checkout of a single repository, or the directory that
 * holds them all. A host's own spec gives its current location; the task's gives the creator's.
 */
export function specRepositoryLocation(spec: WorkspaceSpec): string {
	try {
		return spec.repos.length === 1 ? spec.directory : deriveRepositoryPlacement(spec).repositoryDirectory
	} catch {
		return ''
	}
}

/** The repository names in a spec, for telling you which checkout to point at. */
export function specRepositoryNames(spec: WorkspaceSpec): string[] {
	try {
		return deriveRepositoryPlacement(spec).repositories.map(
			(repository) => repository.creatorPath.split('/').filter(Boolean).at(-1) ?? repository.creatorPath,
		)
	} catch {
		return []
	}
}
