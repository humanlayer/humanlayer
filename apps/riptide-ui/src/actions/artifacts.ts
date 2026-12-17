import type { RiptideApiInputs, RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { isAtArtifactPath } from '@humanlayer/riptide-api-contract/lib/filename-validation'
import { createOptimisticAction } from '@tanstack/react-db'

import type { ArtifactsMetadataCollection } from '@/collections/electric/artifacts-metadata'
import type { QueryArtifactsMetadataCollection } from '@/collections/query/artifacts-metadata'
import type { ConfirmTxFn } from '@/components/providers/SyncProvider'
import type { RiptideApiClient } from '@/orpc/client'

type UpdateDeletionStatusParams = RiptideApiInputs['artifacts']['updateDeletionStatus']
type DeletePathsParams = RiptideApiInputs['artifacts']['delete']
type DeletedBatch = RiptideApiOutputs['artifacts']['delete']
type RestoreBatchParams = { taskId: string; batchId: string }

export function createArtifactActions(
	artifactsMetadataCollection: ArtifactsMetadataCollection | QueryArtifactsMetadataCollection,
	api: Pick<RiptideApiClient, 'artifacts'>,
	artifactsMetadataConfirmTx: ConfirmTxFn,
) {
	// The server names the batch. Until it answers, the row has a deleted_at and no trash_batch_id.
	const showAsDeleted = (artifactId: string) => {
		artifactsMetadataCollection.update(artifactId, (draft) => {
			draft.is_deleted = true
			draft.deleted_at = BigInt(Date.now())
		})
	}
	const showAsRestored = (artifactId: string) => {
		artifactsMetadataCollection.update(artifactId, (draft) => {
			draft.is_deleted = false
			draft.deleted_at = null
			draft.trash_batch_id = null
		})
	}

	const deleteArtifact = createOptimisticAction<Omit<UpdateDeletionStatusParams, 'isDeleted'>>({
		onMutate: ({ artifactId }) => showAsDeleted(artifactId),
		mutationFn: async ({ artifactId }) => {
			const response = await api.artifacts.updateDeletionStatus({ artifactId, isDeleted: true })
			await artifactsMetadataConfirmTx(response.transactionId)
			return response
		},
	})

	const restoreArtifact = createOptimisticAction<Omit<UpdateDeletionStatusParams, 'isDeleted'>>({
		onMutate: ({ artifactId }) => showAsRestored(artifactId),
		mutationFn: async ({ artifactId }) => {
			const response = await api.artifacts.updateDeletionStatus({ artifactId, isDeleted: false })
			await artifactsMetadataConfirmTx(response.transactionId)
			return response
		},
	})

	/**
	 * Deletes everything at the paths, where one that ends in `/` is a whole folder. Resolves to the
	 * batch that restores it, or undefined if nothing was there. Rejects once the rows are back.
	 */
	const deletePaths = async (params: DeletePathsParams): Promise<DeletedBatch | undefined> => {
		let batch: DeletedBatch | undefined
		const deleteAtPaths = createOptimisticAction<DeletePathsParams>({
			onMutate: ({ taskId, paths }) => {
				for (const artifact of artifactsMetadataCollection.toArray) {
					if (artifact.task_id !== taskId || artifact.is_deleted) continue
					if (paths.some((path) => isAtArtifactPath(artifact.file_name, path))) showAsDeleted(artifact.id)
				}
			},
			mutationFn: async (input) => {
				batch = await api.artifacts.delete(input)
				await artifactsMetadataConfirmTx(batch.transactionId)
				return batch
			},
		})
		await deleteAtPaths(params).isPersisted.promise
		return batch
	}

	/** Restores everything one delete removed that is still deleted. */
	const restoreBatch = createOptimisticAction<RestoreBatchParams>({
		onMutate: ({ taskId, batchId }) => {
			for (const artifact of artifactsMetadataCollection.toArray) {
				if (artifact.task_id === taskId && artifact.is_deleted && artifact.trash_batch_id === batchId)
					showAsRestored(artifact.id)
			}
		},
		mutationFn: async (input) => {
			const response = await api.artifacts.restore(input)
			await artifactsMetadataConfirmTx(response.transactionId)
			return response
		},
	})

	return { deleteArtifact, restoreArtifact, deletePaths, restoreBatch }
}
