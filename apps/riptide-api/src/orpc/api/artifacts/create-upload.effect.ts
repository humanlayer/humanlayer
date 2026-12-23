import { Effect } from 'effect'

import { saveArtifact } from '../../../effects/artifacts/save-artifact'
import { mapPostgresErrorToResponse } from '../../../effects/services/postgres/error-mapping'
import { getTransactionId, requireTaskEditPermission } from '../../../effects/services/postgres/helpers'
import { PostgresDb } from '../../../effects/services/postgres/postgres-db.service'
import { S3 } from '../../../effects/services/s3/s3.service'
import { hostUploadRefusal } from '../../../lib/constants'
import { normalizeSubpath } from '../../../lib/normalize-subpath'
import { effectOrpcBaseOrganizationRequired, requiresBillingEffectMiddleware } from '../../effect-base'

export const createUploadApiArtifactProcedure = effectOrpcBaseOrganizationRequired.artifacts.createUpload
	.use(requiresBillingEffectMiddleware)
	.effect(function* ({ input, context, errors }) {
		const postgres = yield* PostgresDb
		const s3 = yield* S3
		const { organizationId, userId } = context.auth
		const { taskId, contentHash, contentType, fileSizeBytes } = input

		const refusal = hostUploadRefusal(fileSizeBytes)
		if (refusal) return yield* Effect.fail(errors.BAD_REQUEST({ data: { message: refusal } }))

		const normalizedFileName = normalizeSubpath(input.fileName)

		const { artifactId, uploadKey, transactionId } = yield* postgres
			.transaction((tx) =>
				Effect.gen(function* () {
					const task = yield* requireTaskEditPermission(tx, { taskId, userId, organizationId })
					// Someone chose this path, as with the CLI, so it is not a host's out-of-date copy.
					const { artifactId, uploadKey } = yield* saveArtifact(tx, {
						task,
						path: normalizedFileName,
						author: userId,
						content: { blob: { hash: contentHash, type: contentType, size: fileSizeBytes } },
					})

					const transactionId = yield* getTransactionId(tx)
					if (!uploadKey) return yield* Effect.die(new Error('A save without bytes has no upload key'))
					return { artifactId, uploadKey, transactionId }
				}),
			)
			.pipe(
				Effect.catchTags({
					InSharedFolderError: ({ message }) =>
						Effect.fail(errors.BAD_REQUEST({ message, data: { message } })),
					TaskNotFoundError: () => Effect.fail(errors.NOT_FOUND()),
					TaskPermissionDeniedError: () =>
						Effect.fail(errors.FORBIDDEN({ data: { message: 'Edit permission required' } })),
					PostgresDbQueryError: (error) => mapPostgresErrorToResponse(error, errors),
					PostgresDbTransactionError: (error) => mapPostgresErrorToResponse(error, errors),
				}),
			)

		const uploadUrl = yield* s3
			.getPresignedUploadUrl(uploadKey, contentType)
			.pipe(
				Effect.mapError(() => errors.SERVICE_UNAVAILABLE({ data: { message: 'Failed to create upload URL' } })),
			)

		return { artifactId, uploadUrl, transactionId }
	})
