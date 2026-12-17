import z from 'zod/v4'

import { contractBuilder } from '../../contract-builder'
import { safeSubpathSchema } from '../../lib/filename-validation'

export const ApplyArtifactChangesInputSchema = z.object({
	taskId: z.uuid(),
	sessionId: z.uuid().optional(),
	moves: z.array(z.object({ artifactId: z.uuid(), from: z.string().min(1), to: safeSubpathSchema })),
	deletes: z.array(
		z.object({
			artifactId: z.uuid(),
			path: z.string().min(1),
			/** The content that the host's file had, hashed as the artifact's own hash is. */
			contentHash: z.string().min(1),
		}),
	),
})

/**
 * Moves and deletes artifacts to match what happened in a host's task folder, all or nothing. Skips an
 * entry whose artifact is no longer at the path the host saw it at, and a delete whose artifact has
 * other content by now. A host may call this only when the heartbeat lists `moveArtifacts`.
 */
export const daemonApplyArtifactChangesContract = contractBuilder.input(ApplyArtifactChangesInputSchema).output(
	z.object({
		/** The moves that weren't skipped, with the artifact that is now at the path. */
		moved: z.array(z.object({ artifactId: z.uuid(), path: z.string() })),
		/** The deletes that weren't skipped. */
		deleted: z.array(z.object({ artifactId: z.uuid(), path: z.string() })),
		/** What was deleted, to restore together. Absent if nothing was. */
		batchId: z.uuid().optional(),
		transactionId: z.string(),
	}),
)
