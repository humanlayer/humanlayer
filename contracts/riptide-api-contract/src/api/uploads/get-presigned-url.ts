import z from 'zod/v4'

import { contractBuilder } from '../../contract-builder'
import { writableSubpathSchema } from '../../lib/filename-validation'

export const GetPresignedUrlInputSchema = z.object({
	taskId: z.uuid().describe('The task to generate an upload URL for'),
	fileName: writableSubpathSchema.describe('The file name of the file to upload'),
	contentType: z.string().min(1).describe('MIME type of the file'),
	contentHash: z
		.string()
		.optional()
		.describe('SHA-256 hash of the file bytes, hex-encoded. With it, replacing a file keeps the earlier one'),
})

export const GetPresignedUrlOutputSchema = z.object({
	uploadUrl: z.string().describe('Pre-signed S3 PUT URL for direct upload'),
	headers: z.record(z.string(), z.string()).optional().describe('Headers to send with the PUT'),
	storedBy: z.literal('contentHash').optional().describe('Pass this on to uploads.create'),
})

export const getPresignedUrlContract = contractBuilder
	.input(GetPresignedUrlInputSchema)
	.output(GetPresignedUrlOutputSchema)
