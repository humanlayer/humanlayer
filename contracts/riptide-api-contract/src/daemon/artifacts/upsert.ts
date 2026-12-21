import z from 'zod/v4'

import { contractBuilder } from '../../contract-builder'
import { writableSubpathSchema } from '../../lib/filename-validation'

// 10MB max content size for text artifacts (stored in PostgreSQL)
const MAX_TEXT_CONTENT_BYTES = 10 * 1024 * 1024

export const UpsertArtifactInputSchema = z.object({
	id: z
		.uuidv7()
		.optional()
		.describe(
			'Optional client-generated artifact ID (uuidv7). Server uses this if provided, otherwise generates one.',
		),
	taskId: z.uuid().describe('The task ID to associate this artifact with'),
	fileName: writableSubpathSchema.describe('The file path/name of the artifact'),
	content: z.string().max(MAX_TEXT_CONTENT_BYTES).describe('The full content of the artifact'),
	// Note: contentHash is computed server-side using ohash, not passed by client
	// NEW: for operations log
	sessionId: z.uuid().optional().describe('Session ID if called from a session context'),
	operationType: z
		.enum(['Write', 'Edit', 'MultiEdit', 'Read'])
		.optional()
		.describe('Type of operation that created/updated this artifact'),
	operationContents: z.record(z.string(), z.any()).optional().describe('Raw tool call JSON from agent SDK'),
	frontmatter: z
		.record(z.string(), z.unknown())
		.optional()
		.describe('Parsed YAML frontmatter from the artifact content'),
})

/**
 * For a host's save of a file in its task folder. The server refuses a file at a path that an artifact
 * moved away from, when it has content that artifact has or had: a host that hasn't heard of the move
 * still has the old copy. A host that has heard sends the artifact here, and the file is saved as a new one.
 */
export const knownMovedAwaySchema = z
	.array(z.uuid())
	.max(100)
	.optional()
	.describe('Artifacts that this host knows moved away from this path, so the file there now is a new one')

export const UpsertArtifactOutputSchema = z.object({
	artifactId: z.uuid(),
	transactionId: z.string(),
	created: z.boolean().describe('True if new artifact was created, false if updated'),
	isStaleCopy: z
		.boolean()
		.optional()
		.describe('True if nothing was saved, because this is an old copy of an artifact that moved to another path'),
	versionNumber: z.number().int().optional().describe('Version number if a new version was created'),
	designQuestionsResolved: z
		.boolean()
		.optional()
		.describe('True if a design-discussion artifact has no open design questions'),
})

export const upsertArtifactContract = contractBuilder
	.input(UpsertArtifactInputSchema.extend({ knownMovedAway: knownMovedAwaySchema }))
	.output(UpsertArtifactOutputSchema)
