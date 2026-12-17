import { Effect } from 'effect'

import { saveArtifact } from '../../../effects/artifacts/save-artifact'
import { mapPostgresErrorToResponse } from '../../../effects/services/postgres/error-mapping'
import { getTransactionId, requireTaskEditPermission } from '../../../effects/services/postgres/helpers'
import { PostgresDb } from '../../../effects/services/postgres/postgres-db.service'
import { S3 } from '../../../effects/services/s3/s3.service'
import { hostUploadRefusal } from '../../../lib/constants'
import { normalizeSubpath } from '../../../lib/normalize-subpath'
import { buildS3Key } from '../../../lib/s3-key-builder'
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

		const { artifactId, transactionId } = yield* postgres
			.transaction((tx) =>
				Effect.gen(function* () {
					const task = yield* requireTaskEditPermission(tx, { taskId, userId, organizationId })
					const { artifactId } = yield* saveArtifact(tx, {
						task,
						path: normalizedFileName,
						author: userId,
						content: { blob: { hash: contentHash, type: contentType, size: fileSizeBytes } },
						keepsHistory: false,
					})

					const transactionId = yield* getTransactionId(tx)
					return { artifactId, transactionId }
				}),
			)
			.pipe(
				Effect.catchTags({
					TaskNotFoundError: () => Effect.fail(errors.NOT_FOUND()),
					TaskPermissionDeniedError: () =>
						Effect.fail(errors.FORBIDDEN({ data: { message: 'Edit permission required' } })),
					PostgresDbQueryError: (error) => mapPostgresErrorToResponse(error, errors),
					PostgresDbTransactionError: (error) => mapPostgresErrorToResponse(error, errors),
				}),
			)

		const uploadUrl = yield* s3
			.getPresignedUploadUrl(buildS3Key(organizationId, taskId, normalizedFileName), contentType)
			.pipe(
				Effect.mapError(() => errors.SERVICE_UNAVAILABLE({ data: { message: 'Failed to create upload URL' } })),
			)

		return { artifactId, uploadUrl, transactionId }
	})
