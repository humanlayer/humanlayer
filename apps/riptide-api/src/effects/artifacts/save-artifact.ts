import { type ArtifactOperationType, artifactOperationsLog } from '@humanlayer/db/tables/artifact-operations-log'
import { artifactVersions } from '@humanlayer/db/tables/artifact-versions'
import { type Artifact, artifacts } from '@humanlayer/db/tables/artifacts'
import { and, eq, max } from 'drizzle-orm'
import { Clock, Effect } from 'effect'
import { hash as hashText } from 'ohash'

import { buildS3Key } from '../../lib/s3-key-builder'
import type { PostgresTransaction } from '../services/postgres/postgres-db.service'
import { outOfTrash } from './trash'

interface TextContent {
	text: string
	/** Replaces the artifact's frontmatter. Without it, the artifact keeps what it has. */
	frontmatter?: Record<string, unknown>
	/** Set for a file that a user attached, which is also when the artifact says how large it is. */
	type?: string
}

interface BlobContent {
	hash: string
	type: string
	size: number
}

export interface SaveArtifactInput {
	/** Lock it first, as `requireTaskEditPermission` does, so saves to one path wait for each other. */
	task: { id: string; slug: string | null; organization_id: string; resource_owner_user_id: string | null }
	/** Already normalized. */
	path: string
	/** The user who saves. */
	author: string
	content: TextContent | { blob: BlobContent }
	/** The ID for an artifact that doesn't exist yet. */
	newId?: string
	/** The tool call behind the save. */
	operation?: { type: ArtifactOperationType; contents: Record<string, unknown>; sessionId: string | undefined }
	/** Keeps the content that this save replaces. */
	keepsHistory: boolean
}

export interface SavedArtifact {
	artifactId: string
	outcome: 'created' | 'updated' | 'unchanged'
	/** The version that now holds the content from before. */
	versionNumber?: number
}

/**
 * Saves content at a path of a task, which is the only way content reaches an existing task's
 * artifacts. Saving to a deleted name restores the artifact. Callers check permission first.
 */
export const saveArtifact = Effect.fn('artifacts.save')(function* (tx: PostgresTransaction, input: SaveArtifactInput) {
	const { task, path, author } = input
	const ownership = {
		task_id: task.id,
		task_slug: task.slug,
		resource_owner_user_id: task.resource_owner_user_id ?? author,
		organization_id: task.organization_id,
		created_by: author,
	}
	const columns = columnsFor(input)

	const [existing] = yield* tx.query(
		tx.client
			.select()
			.from(artifacts)
			.where(and(eq(artifacts.task_id, task.id), eq(artifacts.file_name, path)))
			.limit(1),
	)

	const isUnchanged = existing?.content_hash === columns.content_hash
	const versionNumber =
		existing && !isUnchanged && input.keepsHistory ? yield* keepVersion(tx, existing, ownership) : undefined

	const [row] = yield* tx.query(
		existing
			? tx.client
					.update(artifacts)
					.set({
						...columns,
						task_slug: task.slug,
						last_updated_at: BigInt(yield* Clock.currentTimeMillis),
						...outOfTrash,
					})
					.where(eq(artifacts.id, existing.id))
					.returning({ id: artifacts.id })
			: tx.client
					.insert(artifacts)
					.values({ ...ownership, ...columns, id: input.newId, file_name: path })
					.returning({ id: artifacts.id }),
	)
	if (!row) return yield* Effect.die(new Error('The artifact was not saved'))

	const saved: SavedArtifact = {
		artifactId: row.id,
		outcome: !existing ? 'created' : isUnchanged ? 'unchanged' : 'updated',
		versionNumber,
	}

	if (input.operation) {
		const { type, contents, sessionId } = input.operation
		yield* tx.query(
			tx.client.insert(artifactOperationsLog).values({
				...ownership,
				artifact_id: saved.artifactId,
				session_id: sessionId ?? null,
				operation_type: type,
				operation_contents: contents,
				version_created: saved.versionNumber !== undefined,
			}),
		)
	}
	return saved
})

/** Text lives in the row, and bytes live in S3. So each kind clears what the other one set. */
function columnsFor({ task, path, content }: SaveArtifactInput) {
	if ('blob' in content) {
		return {
			storage_type: 's3',
			s3_key: buildS3Key(task.organization_id, task.id, path),
			content: '',
			content_hash: content.blob.hash,
			content_type: content.blob.type,
			file_size_bytes: BigInt(content.blob.size),
		}
	}
	const { text, frontmatter, type } = content
	return {
		storage_type: 'postgres',
		s3_key: null,
		content: text,
		content_hash: hashText(text),
		content_type: type ?? null,
		file_size_bytes: type === undefined ? null : BigInt(Buffer.byteLength(text, 'utf8')),
		frontmatter,
	}
}

/** Adds what the artifact holds now to its history, and returns the version's number. */
function keepVersion(
	tx: PostgresTransaction,
	artifact: Artifact,
	ownership: Omit<
		typeof artifactVersions.$inferInsert,
		'artifact_id' | 'content' | 'content_hash' | 'version_number'
	>,
) {
	return Effect.gen(function* () {
		const [latest] = yield* tx.query(
			tx.client
				.select({ number: max(artifactVersions.version_number) })
				.from(artifactVersions)
				.where(eq(artifactVersions.artifact_id, artifact.id)),
		)
		const versionNumber = (latest?.number ?? 0) + 1
		yield* tx.query(
			tx.client.insert(artifactVersions).values({
				...ownership,
				artifact_id: artifact.id,
				content: artifact.content,
				content_hash: artifact.content_hash,
				version_number: versionNumber,
			}),
		)
		return versionNumber
	})
}
