import z from 'zod/v4'

import { contractBuilder } from '../../contract-builder'

export const RestoreArtifactsInputSchema = z.object({
	taskId: z.uuid(),
	artifactIds: z
		.array(z.uuid())
		.min(1)
		.max(10_000) // a deleted folder can hold far more artifacts than a delete can name paths
		.describe('The artifactIds that artifacts.delete returned, to undo that delete'),
})

export const RestoreArtifactsOutputSchema = z.object({
	transactionId: z.string(),
})

/** Undoes a delete: restores all of the artifacts, or fails and changes nothing. Their public links stay off. */
export const restoreArtifactsContract = contractBuilder
	.input(RestoreArtifactsInputSchema)
	.output(RestoreArtifactsOutputSchema)
