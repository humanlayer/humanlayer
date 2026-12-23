import z from 'zod/v4'

import { contractBuilder } from '../../contract-builder'
import { artifactPathSchema } from '../../lib/filename-validation'

export const DeleteArtifactsInputSchema = z.object({
	taskId: z.uuid(),
	paths: z
		.array(artifactPathSchema)
		.min(1)
		.max(500)
		.describe('Artifacts to delete. A path that ends in / is a whole folder'),
})

export const DeleteArtifactsOutputSchema = z.object({
	/** The artifacts this call deleted. Pass them to `artifacts.restore` to undo it. */
	artifactIds: z.array(z.uuid()),
	transactionId: z.string(),
})

/** Deletes every artifact at the paths and turns off their public links, or fails and changes nothing. */
export const deleteArtifactsContract = contractBuilder
	.input(DeleteArtifactsInputSchema)
	.output(DeleteArtifactsOutputSchema)
