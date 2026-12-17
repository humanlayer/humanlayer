import z from 'zod/v4'

import { contractBuilder } from '../../contract-builder'
import { safeSubpathSchema } from '../../lib/filename-validation'

/**
 * Where earlier calls asked to move the artifact, if the host never got their answer. The server may have
 * done it since, even while this call was on its way.
 */
const maybeAtSchema = z.array(z.string().min(1)).optional()

export const ApplyArtifactChangesInputSchema = z.object({
	taskId: z.uuid(),
	sessionId: z.uuid().optional(),
	moves: z.array(
		z.object({
			artifactId: z.uuid(),
			from: z.string().min(1),
			to: safeSubpathSchema,
			maybeAt: maybeAtSchema,
		}),
	),
	deletes: z.array(
		z.object({
			artifactId: z.uuid(),
			path: z.string().min(1),
			maybeAt: maybeAtSchema,
			/** The content that the host's file had, hashed as the artifact's own hash is. */
			contentHash: z.string().min(1),
		}),
	),
})

/**
 * Moves and deletes artifacts to match what happened in a host's task folder, all or nothing. Skips an
 * entry whose artifact is neither at the path the host saw it at nor where it may be since, and a delete
 * whose artifact has other content by now. A host may call this only when the heartbeat lists `moveArtifacts`.
 */
export const daemonApplyArtifactChangesContract = contractBuilder.input(ApplyArtifactChangesInputSchema).output(
	z.object({
		/** The moves that weren't skipped, or were done before, with the artifact that is now at the path. */
		moved: z.array(z.object({ artifactId: z.uuid(), path: z.string() })),
		/** The deletes that weren't skipped. */
		deleted: z.array(z.object({ artifactId: z.uuid(), path: z.string() })),
		/** What was deleted, to restore together. Absent if nothing was. */
		batchId: z.uuid().optional(),
		transactionId: z.string(),
	}),
)
