import z from 'zod/v4'

import { contractBuilder } from '../../contract-builder'

export const RestoreArtifactsInputSchema = z.union([
	z.strictObject({
		taskId: z.uuid(),
		batchId: z.uuid().describe('Restore everything that one delete call removed'),
	}),
	z.strictObject({
		taskId: z.uuid(),
		artifactIds: z.array(z.uuid()).min(1).max(500).describe('Restore these artifacts'),
	}),
])

export const RestoreArtifactsOutputSchema = z.object({
	count: z.number().int().nonnegative(),
	transactionId: z.string(),
})

/** Restores all of the artifacts, or fails and changes nothing. Their public links stay off. */
export const restoreArtifactsContract = contractBuilder
	.input(RestoreArtifactsInputSchema)
	.output(RestoreArtifactsOutputSchema)
