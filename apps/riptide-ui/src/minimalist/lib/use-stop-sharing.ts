import { isInSharedFolder } from '@humanlayer/riptide-api-contract/lib/filename-validation'
import { ORPCError } from '@orpc/client'

import { createSharedFolderActions } from '@/actions/folders'
import { useSync, useSyncInternal } from '@/components/providers/SyncProvider'
import type { SharedFolder } from '@/hooks/live-queries/useSharedFolders'
import { useUi } from '@/minimalist/lib/ui-state'
import { useRiptideApi } from '@/orpc/client'

/**
 * Stops showing another task's folder in this one. It goes at once, and comes back if that fails. You can undo
 * it when you can open the source task, since sharing needs that.
 */
export function useStopSharing() {
	const { client: api } = useRiptideApi()
	const { sharedFoldersCollection, artifactsMetadataCollection } = useSync()
	const { confirmTx } = useSyncInternal()
	const { showToast } = useUi()

	// Silent, because the toast below says what went wrong and what to do, and the server's own message would replace it.
	const shareAgain = ({ name, taskId, sourceTaskId, sourcePath }: SharedFolder) =>
		void api.folders.share({ sourceTaskId, sourcePath, taskId, name }, { context: { silent: true } }).catch(() => {
			const fileNames = artifactsMetadataCollection.toArray
				.filter((artifact) => artifact.task_id === taskId && !artifact.is_deleted)
				.map((artifact) => artifact.file_name)
			showToast(shareAgainFailure(name, fileNames))
		})

	return (folder: SharedFolder) => {
		const { id, taskId, name, sourceTask } = folder
		const undo = sourceTask ? { label: 'Undo', run: () => shareAgain(folder) } : undefined
		createSharedFolderActions(sharedFoldersCollection, api, confirmTx.sharedFolders)
			.unshareFolder({ id, taskId, name })
			.isPersisted.promise.then(
				() => showToast(`Stopped sharing ${name}`, undo),
				(error: unknown) => showToast(stopSharingFailure(name, error)),
			)
	}
}

/** Why sharing `name` could not stop. It shows again unless someone stopped sharing it first. */
export function stopSharingFailure(name: string, error: unknown): string {
	const code = error instanceof ORPCError ? error.code : undefined
	if (code === 'NOT_FOUND') return `Could not stop sharing ${name}. It is no longer shared with this task.`
	if (code === 'FORBIDDEN')
		return `Could not stop sharing ${name}. You can no longer edit this task. Ask the task's owner for access.`
	return `Could not stop sharing ${name}. It is back in the list.`
}

/**
 * Why Undo could not share the folder again, given the names of the task's own files. When one of them took
 * the folder's name in the meantime, the server refuses the name; renaming or deleting it is what helps.
 */
export function shareAgainFailure(name: string, fileNames: readonly string[]): string {
	const taken = fileNames.filter((fileName) => isInSharedFolder(fileName, name))
	if (taken.length === 0) return `Could not share ${name} again. Ask the agent to share it with this task.`
	const what = taken.some((fileName) => fileName.includes('/'))
		? `This task now has its own ${name} folder.`
		: `This task now has an artifact called ${name}.`
	return `Could not share ${name} again. ${what} Rename or delete it, then ask the agent to share ${name} again.`
}
