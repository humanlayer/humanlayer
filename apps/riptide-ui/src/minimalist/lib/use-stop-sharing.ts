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
	const { sharedFoldersCollection } = useSync()
	const { confirmTx } = useSyncInternal()
	const { showToast } = useUi()

	const shareAgain = ({ name, taskId, sourceTaskId, sourcePath }: SharedFolder) =>
		void api.folders
			.share({ sourceTaskId, sourcePath, taskId, name })
			.catch(() => showToast(`Could not share ${name} again. Ask the agent to share it with this task.`))

	return (folder: SharedFolder) => {
		const { id, taskId, name, sourceTask } = folder
		const undo = sourceTask ? { label: 'Undo', run: () => shareAgain(folder) } : undefined
		createSharedFolderActions(sharedFoldersCollection, api, confirmTx.sharedFolders)
			.unshareFolder({ id, taskId, name })
			.isPersisted.promise.then(
				() => showToast(`Stopped sharing ${name}`, undo),
				() => showToast(`Could not stop sharing ${name}. It is back in the list.`),
			)
	}
}
