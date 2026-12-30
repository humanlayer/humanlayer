import { ORPCError } from '@orpc/client'

import { createArtifactActions } from '@/actions/artifacts'
import { useSync, useSyncInternal } from '@/components/providers/SyncProvider'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { useBrowserAuth } from '@/hooks/use-browser-auth'
import { useTaskPermissions } from '@/hooks/useTaskPermissions'
import { artifactName } from '@/minimalist/lib/artifacts'
import { useTask } from '@/minimalist/lib/data'
import { plural } from '@/minimalist/lib/format'
import { useUi } from '@/minimalist/lib/ui-state'
import { useRiptideApi } from '@/orpc/client'

/**
 * Deletes a task's artifacts and folders, with an undo toast. Each change shows at once, and goes back
 * if it fails. `canEditTask` is whether you may delete them.
 */
export function useArtifactDelete(taskId: string) {
	const { client: api } = useRiptideApi()
	const { artifactsMetadataCollection, taskOrganizationAclsCollection, taskUserAclsCollection } = useSync()
	const { confirmTx } = useSyncInternal()
	const { user } = useBrowserAuth()
	const { showToast } = useUi()
	const { task } = useTask(taskId)
	const { canEditTask } = useTaskPermissions(
		task ?? undefined,
		user?.id,
		taskOrganizationAclsCollection,
		taskUserAclsCollection,
	)
	const actions = () => createArtifactActions(artifactsMetadataCollection, api, confirmTx.artifactsMetadata)

	const couldNotDelete = (name: string) => (error: unknown) => showToast(deleteFailure(name, error))
	const couldNotRestore = (name: string) => (error: unknown) => showToast(restoreFailure(name, error))

	const deleteArtifact = (artifact: TaskArtifact) => {
		const name = artifactName(artifact.file_name)
		const actionsForArtifact = actions()
		const undo = () =>
			void actionsForArtifact
				.restoreArtifact({ artifactId: artifact.id, silent: true })
				.isPersisted.promise.catch(couldNotRestore(name))
		actionsForArtifact
			.deleteArtifact({ artifactId: artifact.id, silent: true })
			.isPersisted.promise.then(
				() => showToast(`Deleted ${name}`, { label: 'Undo', run: undo }),
				couldNotDelete(name),
			)
	}

	const deleteFolder = (path: string) => {
		const actionsForFolder = actions()
		void actionsForFolder.deletePaths({ taskId, paths: [`${path}/`] }).then((deleted) => {
			if (!deleted) return
			const undo = () =>
				void actionsForFolder
					.restoreArtifacts({ taskId, artifactIds: deleted.artifactIds, silent: true })
					.isPersisted.promise.catch(couldNotRestore(path))
			showToast(`Deleted ${path} · ${plural(deleted.artifactIds.length, 'artifact')}`, {
				label: 'Undo',
				run: undo,
			})
		}, couldNotDelete(path))
	}

	return { canEditTask, deleteArtifact, deleteFolder }
}

/**
 * Why `name` could not be deleted. It shows again unless it is gone already, as when the agent removed
 * it first.
 */
export function deleteFailure(name: string, error: unknown): string {
	const code = error instanceof ORPCError ? error.code : undefined
	if (code === 'NOT_FOUND') return `Could not delete ${name}. It is no longer in this task.`
	if (code === 'FORBIDDEN')
		return `Could not delete ${name}. You can no longer edit this task. Ask the task's owner for access.`
	return `Could not delete ${name}. It is back in the list.`
}

/** Why Undo could not bring `name` back. Only a failure that may pass on its own is worth trying again. */
function restoreFailure(name: string, error: unknown): string {
	const code = error instanceof ORPCError ? error.code : undefined
	// The server refuses a path inside a folder that another task now shares with this one.
	if (code === 'BAD_REQUEST')
		return `Could not restore ${name}. A folder that another task shares with this one is now at its path, so it stays deleted.`
	if (code === 'NOT_FOUND') return `Could not restore ${name}. It is no longer in this task.`
	if (code === 'FORBIDDEN')
		return `Could not restore ${name}. You can no longer edit this task. Ask the task's owner for access.`
	return `Could not restore ${name}. Try again.`
}
