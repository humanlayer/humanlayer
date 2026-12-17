import z from 'zod/v4'

import { contractBuilder } from '../../contract-builder'
import { DaemonUploadInputSchema } from './request-upload'

/** Saves a file whose bytes `requestUpload` already took. Takes the same input. */
export const daemonSaveUploadContract = contractBuilder.input(DaemonUploadInputSchema).output(
	z.object({
		artifactId: z.uuid(),
		transactionId: z.string(),
	}),
)
