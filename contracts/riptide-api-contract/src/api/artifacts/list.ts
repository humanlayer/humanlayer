import z from 'zod/v4'

import { contractBuilder } from '../../contract-builder'
import { artifactPathSchema } from '../../lib/filename-validation'

export const ListArtifactsInputSchema = z.object({
	taskId: z.uuid(),
	path: artifactPathSchema.optional().describe('Only this artifact, or a whole folder if it ends in /'),
	includeDeleted: z.boolean().optional().describe('Also list deleted artifacts'),
})

export const ArtifactListItemSchema = z.object({
	id: z.uuid(),
	fileName: z.string(),
	contentHash: z.string(),
	storageType: z.enum(['postgres', 's3']),
	fileSizeBytes: z.number().nullable(),
	isDeleted: z.boolean(),
	/** When its content was last saved, in milliseconds. Deleting and restoring don't change it. */
	updatedAt: z.number(),
})

export const ListArtifactsOutputSchema = z.object({
	artifacts: z.array(ArtifactListItemSchema),
})

export const listArtifactsContract = contractBuilder.input(ListArtifactsInputSchema).output(ListArtifactsOutputSchema)
