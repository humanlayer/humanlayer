import z from 'zod/v4'

import { contractBuilder } from '../../contract-builder'
import { DaemonUploadInputSchema } from './request-upload'
import { knownMovedAwaySchema } from './upsert'

/** Saves a file whose bytes `requestUpload` already took. Takes the same input, and `knownMovedAway`. */
export const daemonSaveUploadContract = contractBuilder
	.input(DaemonUploadInputSchema.extend({ knownMovedAway: knownMovedAwaySchema }))
	.output(
		z.object({
			artifactId: z.uuid(),
			transactionId: z.string(),
			/** Nothing was saved, because this is an old copy of an artifact that moved to another path. */
			isStaleCopy: z.boolean().optional(),
		}),
	)
