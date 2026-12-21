import z from 'zod/v4'

import { contractBuilder } from '../../contract-builder'
import { writableSubpathSchema } from '../../lib/filename-validation'

export const CreateUploadInputSchema = z.object({
	taskId: z.uuid().describe('The task to associate this upload with'),
	fileName: writableSubpathSchema.describe('The file name of the uploaded file'),
	contentType: z.string().min(1).describe('MIME type of the file'),
	contentHash: z.string().min(1).describe('SHA-256 hash of the file bytes, hex-encoded'),
	fileSizeBytes: z.number().int().positive().describe('File size in bytes'),
	storedBy: z
		.literal('contentHash')
		.optional()
		.describe('What getPresignedUrl returned. Without it, the file is stored by its name'),
})

export const CreateUploadOutputSchema = z.object({
	artifactId: z.uuid(),
	transactionId: z.string(),
})

export const createUploadContract = contractBuilder.input(CreateUploadInputSchema).output(CreateUploadOutputSchema)
