import { Effect } from 'effect'

import { saveArtifact } from '../../../effects/artifacts/save-artifact'
import { mapPostgresErrorToResponse } from '../../../effects/services/postgres/error-mapping'
import { getTransactionId, requireTaskEditPermission } from '../../../effects/services/postgres/helpers'
import { PostgresDb } from '../../../effects/services/postgres/postgres-db.service'
import { hostUploadRefusal } from '../../../lib/constants'
import { normalizeSubpath } from '../../../lib/normalize-subpath'
import { buildBlobKey } from '../../../lib/s3-key-builder'
import { effectOrpcDaemonBase, requiresDaemonBillingEffectMiddleware } from '../../effect-base'

export const daemonSaveUploadProcedure = effectOrpcDaemonBase.artifacts.saveUpload
	.use(requiresDaemonBillingEffectMiddleware)
	.effect(function* ({ input, context, errors }) {
		const postgres = yield* PostgresDb
		const { organizationId, userId } = context.auth
		const { taskId, contentHash, contentType, fileSizeBytes } = input

		const refusal = hostUploadRefusal(fileSizeBytes)
		if (refusal) return yield* Effect.fail(errors.BAD_REQUEST({ data: { message: refusal } }))
		const uploadedTo = buildBlobKey(organizationId, taskId, contentHash)
		if (!uploadedTo)
			return yield* Effect.fail(errors.BAD_REQUEST({ data: { message: 'contentHash is not a SHA-256 hash' } }))
		const path = normalizeSubpath(input.fileName)

		return yield* postgres
			.transaction((tx) =>
				Effect.gen(function* () {
					const task = yield* requireTaskEditPermission(tx, { taskId, userId, organizationId })
					const { artifactId, outcome } = yield* saveArtifact(tx, {
						task,
						path,
						author: userId,
						content: { blob: { hash: contentHash, type: contentType, size: fileSizeBytes, uploadedTo } },
						isFromTaskFolder: true,
						knownMovedAway: input.knownMovedAway,
					})
					const isStaleCopy = outcome === 'stale copy'
					return { artifactId, isStaleCopy, transactionId: yield* getTransactionId(tx) }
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
	})
