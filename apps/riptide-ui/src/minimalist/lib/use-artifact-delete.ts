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

	const couldNotDelete = (name: string) => showToast(`Could not delete ${name}. It is back in the list.`)
	const couldNotRestore = (name: string) => showToast(`Could not restore ${name}. Try again.`)

	const deleteArtifact = (artifact: TaskArtifact) => {
		const name = artifactName(artifact.file_name)
		const actionsForArtifact = actions()
		const undo = () =>
			void actionsForArtifact
				.restoreArtifact({ artifactId: artifact.id })
				.isPersisted.promise.catch(() => couldNotRestore(name))
		actionsForArtifact.deleteArtifact({ artifactId: artifact.id }).isPersisted.promise.then(
			() => showToast(`Deleted ${name}`, { label: 'Undo', run: undo }),
			() => couldNotDelete(name),
		)
	}

	const deleteFolder = (path: string) => {
		const actionsForFolder = actions()
		void actionsForFolder.deletePaths({ taskId, paths: [`${path}/`] }).then(
			(deleted) => {
				if (!deleted) return
				const undo = () =>
					void actionsForFolder
						.restoreArtifacts({ taskId, artifactIds: deleted.artifactIds })
						.isPersisted.promise.catch(() => couldNotRestore(path))
				showToast(`Deleted ${path} · ${plural(deleted.artifactIds.length, 'artifact')}`, {
					label: 'Undo',
					run: undo,
				})
			},
			() => couldNotDelete(path),
		)
	}

	return { canEditTask, deleteArtifact, deleteFolder }
}
