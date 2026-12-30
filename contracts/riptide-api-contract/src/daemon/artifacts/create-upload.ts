import z from 'zod/v4'

import { contractBuilder } from '../../contract-builder'
import { writableSubpathSchema } from '../../lib/filename-validation'
import { knownMovedAwaySchema } from './upsert'

export const DaemonCreateUploadInputSchema = z.object({
	taskId: z.uuid(),
	fileName: writableSubpathSchema,
	contentType: z.string().min(1),
	contentHash: z.string().min(1),
	fileSizeBytes: z.number().int().positive(),
})

export const DaemonCreateUploadOutputSchema = z.object({
	artifactId: z.uuid(),
	uploadUrl: z.string(),
	transactionId: z.string(),
	/** Nothing was saved, because this is an old copy of an artifact that moved. Nothing reads its bytes. */
	isStaleCopy: z.boolean().optional(),
})

export const daemonCreateUploadContract = contractBuilder
	.input(DaemonCreateUploadInputSchema.extend({ knownMovedAway: knownMovedAwaySchema }))
	.output(DaemonCreateUploadOutputSchema)
