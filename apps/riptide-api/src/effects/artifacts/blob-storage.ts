import { artifactVersions } from '@humanlayer/db/tables/artifact-versions'
import { type Artifact, artifacts } from '@humanlayer/db/tables/artifacts'
import { and, eq, ne } from 'drizzle-orm'
import { Effect } from 'effect'

import { buildBlobKey, buildS3Key, buildUncheckedBlobKey, isBlobKey, isNameKey } from '../../lib/s3-key-builder'
import { checksumHeaders } from '../../lib/s3-service'
import type { PostgresTransaction } from '../services/postgres/postgres-db.service'
import { S3 } from '../services/s3/s3.service'

/** For an app that stores a file by its name, and so replaces the bytes that are there. */
export const WOULD_ERASE_A_VERSION =
	'This upload would erase an earlier version of the file. Update or reload HumanLayer, then try again.'

/**
 * A signed upload for bytes with this hash, or undefined if the hash isn't SHA-256. Storage checks the
 * bytes, so nobody can replace the ones that are there. The client must send the headers.
 */
export const presignCheckedUpload = Effect.fn('artifacts.presign_checked_upload')(function* (input: {
	organizationId: string
	taskId: string
	contentHash: string
	contentType: string
}) {
	const { organizationId, taskId, contentHash, contentType } = input
	const key = buildBlobKey(organizationId, taskId, contentHash)
	if (!key) return undefined
	const s3 = yield* S3
	const uploadUrl = yield* s3.presignUpload({ key, contentType, sha256: contentHash })
	return { uploadUrl, headers: checksumHeaders(contentHash) }
})

/** Files with the same bytes can share a key and have different types, so the type is the file's own. */
export const presignBlobDownload = Effect.fn('artifacts.presign_blob_download')(function* (
	key: string,
	contentType: string | null,
) {
	const s3 = yield* S3
	return yield* s3.presignDownload(contentType ? { key, contentType } : { key })
})

interface BlobSave {
	task: { id: string; organization_id: string }
	path: string
	hash: string
	existing: Pick<Artifact, 'content_hash' | 's3_key'> | undefined
}

/** The key for an artifact's row, and the one to upload to unless `uploadedTo` has the bytes already. */
export const chooseBlobKeys = Effect.fn('artifacts.choose_blob_keys')(function* (
	tx: PostgresTransaction,
	save: BlobSave & { uploadedTo?: string },
) {
	const uploadKey = save.uploadedTo ? undefined : yield* chooseUncheckedKey(tx, save)
	const checkedKey = buildBlobKey(save.task.organization_id, save.task.id, save.hash)
	// Bytes that storage checked are better than another copy that it didn't check.
	const hasCheckedBytes = checkedKey !== undefined && save.existing?.s3_key === checkedKey
	return { s3Key: hasCheckedBytes ? checkedKey : (save.uploadedTo ?? uploadKey ?? null), uploadKey }
})

/**
 * Storage can't check an upload from a host or app that doesn't send the hash with the bytes: anything
 * can land at its key while the URL is valid. So this is never a key that a version, another artifact
 * or a checked upload uses.
 */
const chooseUncheckedKey = Effect.fnUntraced(function* (
	tx: PostgresTransaction,
	{ task, path, hash, existing }: BlobSave,
) {
	const { id: taskId, organization_id: organizationId } = task
	if (existing?.s3_key && existing.content_hash === hash) {
		// Sending the same content again can repair an upload that never arrived.
		const key = existing.s3_key
		if (!(yield* isKeyInUse(tx, { taskId, key, exceptPath: path }))) return key
	} else if (!buildBlobKey(organizationId, taskId, hash)) {
		const key = buildS3Key(organizationId, taskId, path)
		if (!(yield* isKeyInUse(tx, { taskId, key }))) return key
	}
	return buildUncheckedBlobKey(organizationId, taskId, hash)
})

/**
 * The key for a version of these bytes, which nothing may write to again. A URL for a file's name can
 * be signed before the save that makes the version and used for 15 minutes after it, so the bytes at a
 * name key get a copy at a new key. A save calls this before it writes the version's row, so a row
 * never names a copy that isn't there, and a copy that fails fails the save. Bytes that never arrived
 * can't be copied, so their version keeps the name key, and `isKeyInUse` then refuses new URLs for it.
 * A move uses this too, for the bytes of an artifact that leaves its name.
 */
export const keyForVersion = Effect.fn('artifacts.key_for_version')(function* (
	task: { id: string; organization_id: string },
	bytes: { s3Key: string; contentHash: string },
) {
	const { s3Key, contentHash } = bytes
	if (!isNameKey(s3Key)) return s3Key
	const s3 = yield* S3
	const copyKey = buildUncheckedBlobKey(task.organization_id, task.id, contentHash)
	return yield* s3.copyObject({ from: s3Key, to: copyKey }).pipe(
		Effect.as(copyKey),
		Effect.catchTag('S3CopyError', (error) =>
			error.isMissingSource
				? Effect.logWarning('A version keeps a name key, which has no bytes to copy').pipe(
						Effect.annotateLogs({ s3Key }),
						Effect.as(s3Key),
					)
				: Effect.die(new Error('Could not copy the bytes of a version', { cause: error })),
		),
	)
})

/** Whether writing to a key could replace bytes that something other than `exceptPath` has. */
export const isKeyInUse = Effect.fn('artifacts.is_key_in_use')(function* (
	tx: PostgresTransaction,
	{ taskId, key, exceptPath }: { taskId: string; key: string; exceptPath?: string },
) {
	if (isBlobKey(key)) return true
	const inTask = eq(artifacts.task_id, taskId)
	const isOther = exceptPath === undefined ? undefined : ne(artifacts.file_name, exceptPath)
	const [artifact] = yield* tx.query(
		tx.client
			.select({ id: artifacts.id })
			.from(artifacts)
			.where(and(inTask, eq(artifacts.s3_key, key), isOther))
			.limit(1),
	)
	if (artifact) return true
	const [version] = yield* tx.query(
		tx.client
			.select({ id: artifactVersions.id })
			.from(artifactVersions)
			.innerJoin(artifacts, eq(artifacts.id, artifactVersions.artifact_id))
			.where(and(inTask, eq(artifactVersions.s3_key, key)))
			.limit(1),
	)
	return version !== undefined
})
