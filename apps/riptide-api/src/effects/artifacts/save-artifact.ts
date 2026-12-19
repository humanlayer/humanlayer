import { type ArtifactOperationType, artifactOperationsLog } from '@humanlayer/db/tables/artifact-operations-log'
import { artifactVersions } from '@humanlayer/db/tables/artifact-versions'
import { type Artifact, artifacts } from '@humanlayer/db/tables/artifacts'
import { and, arrayContains, desc, eq, exists, max, notInArray, or } from 'drizzle-orm'
import { Clock, Effect } from 'effect'
import { hash as hashText } from 'ohash'

import { buildUncheckedBlobKey } from '../../lib/s3-key-builder'
import type { PostgresTransaction } from '../services/postgres/postgres-db.service'
import { chooseBlobKeys, keyForVersion } from './blob-storage'
import { refuseInSharedFolder } from './shared-folders'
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
	type: string | null
	size: number | null
	/** The key that has the bytes. Without it, the save picks one and returns it as `uploadKey`. */
	uploadedTo?: string
}

export interface SaveArtifactInput {
	/** Lock it first, as `requireTaskEditPermission` does, so saves to one path wait for each other. */
	task: { id: string; slug: string | null; organization_id: string; resource_owner_user_id: string | null }
	/** Already normalized. */
	path: string
	/** The user who saves. */
	author: string
	content: TextContent | { blob: BlobContent }
	/**
	 * Set when the content comes from a host's task folder, which can be out of date. A file that was
	 * moved away from this path and still has content that it had before isn't saved again.
	 */
	isFromTaskFolder?: boolean
	/**
	 * Artifacts that the host knows moved away from this path. A file there now is a new one, not an
	 * old copy of them, so only the other artifacts that left the path can make it a stale copy.
	 */
	knownMovedAway?: readonly string[]
	/** The ID for an artifact that doesn't exist yet. */
	newId?: string
	/** The tool call behind the save. */
	operation?: { type: ArtifactOperationType; contents: Record<string, unknown>; sessionId: string | undefined }
}

export interface SavedArtifact {
	artifactId: string
	/** `stale copy`: the artifact was moved to another path, and nothing was saved. */
	outcome: 'created' | 'updated' | 'unchanged' | 'stale copy'
	/** The version that now holds the content from before. */
	versionNumber?: number
	/** Where the caller must still put the bytes. */
	uploadKey?: string
}

/**
 * Saves content at a path of a task, which is the only way content reaches an existing task's
 * artifacts. What the artifact held before becomes a version. Saving to a deleted name restores the
 * artifact. Fails for a path in a folder that another task shares with this one. Callers check
 * permission first.
 */
export const saveArtifact = Effect.fn('artifacts.save')(function* (tx: PostgresTransaction, input: SaveArtifactInput) {
	const { task, path, author, content } = input
	yield* refuseInSharedFolder(tx, task, [path])
	const ownership = {
		task_id: task.id,
		task_slug: task.slug,
		resource_owner_user_id: task.resource_owner_user_id ?? author,
		organization_id: task.organization_id,
		created_by: author,
	}

	const [existing] = yield* tx.query(
		tx.client
			.select()
			.from(artifacts)
			.where(and(eq(artifacts.task_id, task.id), eq(artifacts.file_name, path)))
			.limit(1),
	)

	const keys =
		'blob' in content
			? yield* chooseBlobKeys(tx, { task, path, existing, ...content.blob })
			: { s3Key: null, uploadKey: undefined }
	const columns = 'blob' in content ? blobColumns(content.blob, keys.s3Key) : textColumns(content)

	if (!existing && input.isFromTaskFolder) {
		const moved = yield* findMovedAway(tx, {
			taskId: task.id,
			path,
			hash: columns.content_hash,
			knownMovedAway: input.knownMovedAway ?? [],
		})
		// A host that sends the bytes after this still needs somewhere to put them, which nothing reads.
		const uploadKey = keys.uploadKey && buildUncheckedBlobKey(task.organization_id, task.id, columns.content_hash)
		if (moved) return { artifactId: moved.id, outcome: 'stale copy', uploadKey } satisfies SavedArtifact
	}

	const isUnchanged = existing?.content_hash === columns.content_hash
	// An older app stores a file by its name, and sent the new bytes before this save.
	const isAlreadyReplaced = columns.s3_key !== null && existing?.s3_key === columns.s3_key
	const versionNumber =
		existing && !isUnchanged && !isAlreadyReplaced ? yield* keepVersion(tx, existing, ownership) : undefined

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
		uploadKey: keys.uploadKey,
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

/**
 * The artifact that had this path and this content, then or in an earlier version. Not one that the
 * host knows moved away.
 */
const findMovedAway = Effect.fnUntraced(function* (
	tx: PostgresTransaction,
	{
		taskId,
		path,
		hash,
		knownMovedAway,
	}: { taskId: string; path: string; hash: string; knownMovedAway: readonly string[] },
) {
	const hadContent = tx.client
		.select({ id: artifactVersions.id })
		.from(artifactVersions)
		.where(and(eq(artifactVersions.artifact_id, artifacts.id), eq(artifactVersions.content_hash, hash)))
	const [moved] = yield* tx.query(
		tx.client
			.select({ id: artifacts.id })
			.from(artifacts)
			.where(
				and(
					eq(artifacts.task_id, taskId),
					arrayContains(artifacts.former_names, [path]),
					knownMovedAway.length > 0 ? notInArray(artifacts.id, [...knownMovedAway]) : undefined,
					or(eq(artifacts.content_hash, hash), exists(hadContent)),
				),
			)
			.orderBy(artifacts.is_deleted, desc(artifacts.created_at))
			.limit(1),
	)
	return moved
})

// Text lives in the row, and bytes live in S3. So each kind clears what the other one set.

function textColumns({ text, frontmatter, type }: TextContent) {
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

function blobColumns({ hash, type, size }: BlobContent, s3Key: string | null) {
	return {
		storage_type: 's3',
		s3_key: s3Key,
		content: '',
		content_hash: hash,
		content_type: type,
		file_size_bytes: size === null ? null : BigInt(size),
	}
}

/** Adds what the artifact holds now to its history, and returns the version's number. */
function keepVersion(
	tx: PostgresTransaction,
	artifact: Artifact,
	ownership: Pick<
		typeof artifactVersions.$inferInsert,
		'task_slug' | 'resource_owner_user_id' | 'organization_id' | 'created_by'
	> & { task_id: string },
) {
	return Effect.gen(function* () {
		const task = { id: ownership.task_id, organization_id: ownership.organization_id }
		const s3Key =
			artifact.s3_key &&
			(yield* keyForVersion(task, { s3Key: artifact.s3_key, contentHash: artifact.content_hash }))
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
				file_name: artifact.file_name,
				storage_type: artifact.storage_type,
				s3_key: s3Key,
				content_type: artifact.content_type,
				file_size_bytes: artifact.file_size_bytes,
			}),
		)
		return versionNumber
	})
}
