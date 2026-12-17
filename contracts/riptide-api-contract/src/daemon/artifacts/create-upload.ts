import z from 'zod/v4'

import { contractBuilder } from '../../contract-builder'
import { safeSubpathSchema } from '../../lib/filename-validation'

export const DaemonCreateUploadInputSchema = z.object({
	taskId: z.uuid(),
	fileName: safeSubpathSchema,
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
	.input(DaemonCreateUploadInputSchema)
	.output(DaemonCreateUploadOutputSchema)
