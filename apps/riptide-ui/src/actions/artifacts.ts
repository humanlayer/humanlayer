import type { RiptideApiInputs, RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { isAtArtifactPath } from '@humanlayer/riptide-api-contract/lib/filename-validation'
import { createOptimisticAction } from '@tanstack/react-db'

import type { ArtifactsMetadataCollection } from '@/collections/electric/artifacts-metadata'
import type { QueryArtifactsMetadataCollection } from '@/collections/query/artifacts-metadata'
import type { ConfirmTxFn } from '@/components/providers/SyncProvider'
import type { RiptideApiClient } from '@/orpc/client'

type UpdateDeletionStatusParams = RiptideApiInputs['artifacts']['updateDeletionStatus']
type DeletePathsParams = RiptideApiInputs['artifacts']['delete']
type DeletedArtifacts = RiptideApiOutputs['artifacts']['delete']
type RestoreArtifactsParams = RiptideApiInputs['artifacts']['restore']
/** `silent` keeps the app's generic error toast quiet, for a caller that says what failed itself. */
type Silent = { silent?: boolean }
const SILENT = { context: { silent: true } }

export function createArtifactActions(
	artifactsMetadataCollection: ArtifactsMetadataCollection | QueryArtifactsMetadataCollection,
	api: Pick<RiptideApiClient, 'artifacts'>,
	artifactsMetadataConfirmTx: ConfirmTxFn,
) {
	const showAsDeleted = (artifactId: string) => {
		artifactsMetadataCollection.update(artifactId, (draft) => {
			draft.is_deleted = true
		})
	}
	const showAsRestored = (artifactId: string) => {
		artifactsMetadataCollection.update(artifactId, (draft) => {
			draft.is_deleted = false
		})
	}

	const deleteArtifact = createOptimisticAction<Omit<UpdateDeletionStatusParams, 'isDeleted'> & Silent>({
		onMutate: ({ artifactId }) => showAsDeleted(artifactId),
		mutationFn: async ({ artifactId, silent }) => {
			const input = { artifactId, isDeleted: true }
			const response = silent
				? await api.artifacts.updateDeletionStatus(input, SILENT)
				: await api.artifacts.updateDeletionStatus(input)
			await artifactsMetadataConfirmTx(response.transactionId)
			return response
		},
	})

	const restoreArtifact = createOptimisticAction<Omit<UpdateDeletionStatusParams, 'isDeleted'> & Silent>({
		onMutate: ({ artifactId }) => showAsRestored(artifactId),
		mutationFn: async ({ artifactId, silent }) => {
			const input = { artifactId, isDeleted: false }
			const response = silent
				? await api.artifacts.updateDeletionStatus(input, SILENT)
				: await api.artifacts.updateDeletionStatus(input)
			await artifactsMetadataConfirmTx(response.transactionId)
			return response
		},
	})

	/**
	 * Deletes everything at the paths, where one that ends in `/` is a whole folder. Resolves to the IDs
	 * that {@link restoreArtifacts} takes to undo it. Rejects once the rows are back. Silent, since its one
	 * caller says what failed itself.
	 */
	const deletePaths = async (params: DeletePathsParams): Promise<DeletedArtifacts | undefined> => {
		let deleted: DeletedArtifacts | undefined
		const deleteAtPaths = createOptimisticAction<DeletePathsParams>({
			onMutate: ({ taskId, paths }) => {
				for (const artifact of artifactsMetadataCollection.toArray) {
					if (artifact.task_id !== taskId || artifact.is_deleted) continue
					if (paths.some((path) => isAtArtifactPath(artifact.file_name, path))) showAsDeleted(artifact.id)
				}
			},
			mutationFn: async (input) => {
				deleted = await api.artifacts.delete(input, SILENT)
				await artifactsMetadataConfirmTx(deleted.transactionId)
				return deleted
			},
		})
		await deleteAtPaths(params).isPersisted.promise
		return deleted
	}

	/** Undoes {@link deletePaths} with the IDs it resolved to. */
	const restoreArtifacts = createOptimisticAction<RestoreArtifactsParams & Silent>({
		onMutate: ({ artifactIds }) => {
			for (const artifactId of artifactIds) {
				if (artifactsMetadataCollection.get(artifactId)?.is_deleted) showAsRestored(artifactId)
			}
		},
		mutationFn: async ({ silent, ...input }) => {
			const response = silent ? await api.artifacts.restore(input, SILENT) : await api.artifacts.restore(input)
			await artifactsMetadataConfirmTx(response.transactionId)
			return response
		},
	})

	return { deleteArtifact, restoreArtifact, deletePaths, restoreArtifacts }
}
