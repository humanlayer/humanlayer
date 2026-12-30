import { Effect } from 'effect'

import { presignCheckedUpload } from '../../../effects/artifacts/blob-storage'
import { mapPostgresErrorToResponse } from '../../../effects/services/postgres/error-mapping'
import { requireTaskEditPermission } from '../../../effects/services/postgres/helpers'
import { PostgresDb } from '../../../effects/services/postgres/postgres-db.service'
import { hostUploadRefusal } from '../../../lib/constants'
import { effectOrpcDaemonBase, requiresDaemonBillingEffectMiddleware } from '../../effect-base'

export const daemonRequestUploadProcedure = effectOrpcDaemonBase.artifacts.requestUpload
	.use(requiresDaemonBillingEffectMiddleware)
	.effect(function* ({ input, context, errors }) {
		const postgres = yield* PostgresDb
		const { organizationId, userId } = context.auth
		const { taskId, contentHash, contentType, fileSizeBytes } = input

		const refusal = hostUploadRefusal(fileSizeBytes)
		if (refusal) return yield* Effect.fail(errors.BAD_REQUEST({ data: { message: refusal } }))

		yield* postgres
			.transaction((tx) => requireTaskEditPermission(tx, { taskId, userId, organizationId }))
			.pipe(
				Effect.catchTags({
					TaskNotFoundError: () => Effect.fail(errors.NOT_FOUND()),
					TaskPermissionDeniedError: () =>
						Effect.fail(errors.FORBIDDEN({ data: { message: 'Edit permission required' } })),
					PostgresDbQueryError: (error) => mapPostgresErrorToResponse(error, errors),
					PostgresDbTransactionError: (error) => mapPostgresErrorToResponse(error, errors),
				}),
			)

		const upload = yield* presignCheckedUpload({ organizationId, taskId, contentHash, contentType }).pipe(
			Effect.mapError(() => errors.SERVICE_UNAVAILABLE({ data: { message: 'Failed to create upload URL' } })),
		)
		if (!upload)
			return yield* Effect.fail(errors.BAD_REQUEST({ data: { message: 'contentHash is not a SHA-256 hash' } }))
		return upload
	})
