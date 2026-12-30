import type { RiptideApiInputs } from '@humanlayer/riptide-api-contract/contract-router'
import { createOptimisticAction } from '@tanstack/react-db'

import type { SharedFoldersCollection } from '@/collections/electric/shared-folders'
import type { ConfirmTxFn } from '@/components/providers/SyncProvider'
import type { RiptideApiClient } from '@/orpc/client'

/** Silent, since the caller says what failed itself and the server's message would replace it. */
const SILENT = { context: { silent: true } }

export function createSharedFolderActions(
	sharedFoldersCollection: SharedFoldersCollection,
	api: Pick<RiptideApiClient, 'folders'>,
	sharedFoldersConfirmTx: ConfirmTxFn,
) {
	const unshareFolder = createOptimisticAction<RiptideApiInputs['folders']['unshare'] & { id: string }>({
		onMutate: ({ id }) => {
			sharedFoldersCollection.delete(id)
		},
		mutationFn: async ({ taskId, name }) => {
			const response = await api.folders.unshare({ taskId, name }, SILENT)
			await sharedFoldersConfirmTx(response.transactionId)
			return response
		},
	})

	return { unshareFolder }
}
