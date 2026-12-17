import { createArtifactActions } from '@/actions/artifacts'
import { useSync, useSyncInternal } from '@/components/providers/SyncProvider'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { useBrowserAuth } from '@/hooks/use-browser-auth'
import { useTaskPermissions } from '@/hooks/useTaskPermissions'
import type { TrashEntry } from '@/minimalist/lib/artifact-tree'
import { artifactName } from '@/minimalist/lib/artifacts'
import { useTask } from '@/minimalist/lib/data'
import { plural } from '@/minimalist/lib/format'
import { useUi } from '@/minimalist/lib/ui-state'
import { useRiptideApi } from '@/orpc/client'

/**
 * Deletes a task's artifacts and folders with an undo toast, and restores them from the trash. Each
 * change shows at once, and goes back if it fails. `canEditTask` is whether you may delete and restore.
 */
export function useArtifactTrash(taskId: string) {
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

	const couldNotDelete = (name: string) => showToast(`Could not delete ${name}. It is back in the list.`)
	const couldNotRestore = (name: string) => showToast(`Could not restore ${name}. It is still in the trash.`)
	const restoreArtifact = (artifactId: string, name: string) =>
		void actions()
			.restoreArtifact({ artifactId })
			.isPersisted.promise.catch(() => couldNotRestore(name))
	const restoreBatch = (batchId: string, name: string) =>
		void actions()
			.restoreBatch({ taskId, batchId })
			.isPersisted.promise.catch(() => couldNotRestore(name))

	const deleteArtifact = (artifact: TaskArtifact) => {
		const name = artifactName(artifact.file_name)
		const undo = { label: 'Undo', run: () => restoreArtifact(artifact.id, name) }
		actions()
			.deleteArtifact({ artifactId: artifact.id })
			.isPersisted.promise.then(
				() => showToast(`Deleted ${name}`, undo),
				() => couldNotDelete(name),
			)
	}

	const deleteFolder = (path: string) =>
		void actions()
			.deletePaths({ taskId, paths: [`${path}/`] })
			.then(
				(batch) => {
					if (!batch) return
					showToast(`Deleted ${path} · ${plural(batch.count, 'artifact')}`, {
						label: 'Undo',
						run: () => restoreBatch(batch.batchId, path),
					})
				},
				() => couldNotDelete(path),
			)

	const restoreEntry = ({ batchId, artifacts, name }: TrashEntry) => {
		if (batchId) return restoreBatch(batchId, name)
		for (const artifact of artifacts) restoreArtifact(artifact.id, name)
	}

	return { canEditTask, deleteArtifact, deleteFolder, restoreEntry }
}
