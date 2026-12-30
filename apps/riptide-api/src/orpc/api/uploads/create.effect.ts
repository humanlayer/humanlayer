import { Effect } from 'effect'

import { saveArtifact } from '../../../effects/artifacts/save-artifact'
import { mapPostgresErrorToResponse } from '../../../effects/services/postgres/error-mapping'
import { getTransactionId, requireTaskEditPermission } from '../../../effects/services/postgres/helpers'
import { PostgresDb } from '../../../effects/services/postgres/postgres-db.service'
import { Sentry } from '../../../instrument'
import { normalizeSubpath } from '../../../lib/normalize-subpath'
import { buildBlobKey, buildS3Key } from '../../../lib/s3-key-builder'
import { effectOrpcBaseOrganizationRequired } from '../../effect-base'

const MAX_UPLOAD_SIZE_BYTES = 50 * 1024 * 1024 // 50 MB

export const createUploadProcedure = effectOrpcBaseOrganizationRequired.uploads.create.effect(function* ({
	input,
	context,
	errors,
}) {
	const postgres = yield* PostgresDb
	const { userId, organizationId } = context.auth
	const { taskId, contentType, contentHash, fileSizeBytes, storedBy } = input

	const normalizedFileName = normalizeSubpath(input.fileName)

	if (fileSizeBytes > MAX_UPLOAD_SIZE_BYTES) {
		throw errors.BAD_REQUEST({
			data: { message: `File size exceeds maximum of ${MAX_UPLOAD_SIZE_BYTES / 1024 / 1024} MB` },
		})
	}

	const uploadedTo =
		storedBy === 'contentHash'
			? buildBlobKey(organizationId, taskId, contentHash)
			: buildS3Key(organizationId, taskId, normalizedFileName)
	if (!uploadedTo) {
		return yield* Effect.fail(errors.BAD_REQUEST({ data: { message: 'contentHash is not a SHA-256 hash' } }))
	}

	const { artifactId, transactionId } = yield* postgres
		.transaction((tx) =>
			Effect.gen(function* () {
				const task = yield* requireTaskEditPermission(tx, { taskId, userId, organizationId })
				const { artifactId } = yield* saveArtifact(tx, {
					task,
					path: normalizedFileName,
					author: userId,
					content: { blob: { hash: contentHash, type: contentType, size: fileSizeBytes, uploadedTo } },
				})

				const transactionId = yield* getTransactionId(tx)
				return { artifactId, transactionId }
			}),
		)
		.pipe(
			Effect.tapError((e) => Effect.logError(e)),
			Effect.tapError((e) => Effect.sync(() => Sentry.captureException(e))),
			Effect.catchTags({
				InSharedFolderError: ({ message }) => Effect.fail(errors.BAD_REQUEST({ message, data: { message } })),
				TaskNotFoundError: () => Effect.fail(errors.NOT_FOUND()),
				TaskPermissionDeniedError: () =>
					Effect.fail(errors.FORBIDDEN({ data: { message: 'Edit permission required to upload files' } })),
				PostgresDbQueryError: (error) => mapPostgresErrorToResponse(error, errors),
				PostgresDbTransactionError: (error) => mapPostgresErrorToResponse(error, errors),
			}),
		)

	yield* Effect.logInfo('Upload created').pipe(
		Effect.annotateLogs({ taskId, fileName: normalizedFileName, artifactId, contentType, fileSizeBytes }),
	)

	return { artifactId, transactionId }
})
