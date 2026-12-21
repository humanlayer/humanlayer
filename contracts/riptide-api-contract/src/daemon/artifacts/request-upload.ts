import z from 'zod/v4'

import { contractBuilder } from '../../contract-builder'
import { sha256HexSchema } from '../../lib/content-hash'
import { writableSubpathSchema } from '../../lib/filename-validation'

export const DaemonUploadInputSchema = z.object({
	taskId: z.uuid(),
	fileName: writableSubpathSchema,
	contentType: z.string().min(1),
	contentHash: sha256HexSchema,
	fileSizeBytes: z.number().int().positive(),
})

/**
 * Asks where to send a file's bytes. The artifact changes only with `saveUpload`, after the bytes are
 * stored. A host may call these two when the heartbeat lists `saveAfterUpload`.
 */
export const daemonRequestUploadContract = contractBuilder.input(DaemonUploadInputSchema).output(
	z.object({
		uploadUrl: z.string(),
		/** Send these with the PUT. Storage checks the bytes against the hash in them. */
		headers: z.record(z.string(), z.string()),
	}),
)
