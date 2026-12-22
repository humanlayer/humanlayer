import z from 'zod/v4'

import { contractBuilder } from '../../contract-builder'
import { writableSubpathSchema } from '../../lib/filename-validation'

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
			to: writableSubpathSchema,
			maybeAt: maybeAtSchema,
		}),
	),
})

/**
 * Moves artifacts to match what happened in a host's task folder, all or nothing. Skips an entry whose
 * artifact is neither at the path the host saw it at nor where it may be since. A host may call this only
 * when the heartbeat lists `moveArtifacts`.
 */
export const daemonApplyArtifactChangesContract = contractBuilder.input(ApplyArtifactChangesInputSchema).output(
	z.object({
		/** The moves that weren't skipped, or were done before, with the artifact that is now at the path. */
		moved: z.array(z.object({ artifactId: z.uuid(), path: z.string() })),
		transactionId: z.string(),
	}),
)
