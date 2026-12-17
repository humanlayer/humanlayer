import { Effect } from 'effect'

import { saveArtifact } from '../../../effects/artifacts/save-artifact'
import { getTransactionId, requireTaskEditPermission } from '../../../effects/services/postgres/helpers'
import { PostgresDb } from '../../../effects/services/postgres/postgres-db.service'
import { hostUploadRefusal } from '../../../lib/constants'
import { normalizeSubpath } from '../../../lib/normalize-subpath'
import { buildS3Key } from '../../../lib/s3-key-builder'
import logger from '../../../logger'
import { daemonBase, requiresDaemonBillingMiddleware } from '../../base'

export const daemonCreateUploadProcedure = daemonBase.artifacts.createUpload
	.use(requiresDaemonBillingMiddleware)
	.handler(async ({ input, context, errors }) => {
		const { taskId, fileName: rawFileName, contentType, contentHash, fileSizeBytes } = input
		const fileName = normalizeSubpath(rawFileName)
		const { organizationId, userId } = context.auth
		const { effectRuntime, s3 } = context.services

		const refusal = hostUploadRefusal(fileSizeBytes)
		if (refusal) throw errors.BAD_REQUEST({ data: { message: refusal } })

		const { artifactId, transactionId } = await effectRuntime.runPromise(
			Effect.gen(function* () {
				const postgres = yield* PostgresDb
				return yield* postgres.transaction((tx) =>
					Effect.gen(function* () {
						const task = yield* requireTaskEditPermission(tx, { taskId, userId, organizationId })
						const saved = yield* saveArtifact(tx, {
							task,
							path: fileName,
							author: userId,
							content: { blob: { hash: contentHash, type: contentType, size: fileSizeBytes } },
							keepsHistory: false,
						})
						return { artifactId: saved.artifactId, transactionId: yield* getTransactionId(tx) }
					}),
				)
			}).pipe(
				Effect.catchTags({
					TaskNotFoundError: () => Effect.fail(errors.NOT_FOUND()),
					TaskPermissionDeniedError: () =>
						Effect.fail(errors.FORBIDDEN({ message: 'Edit permission required' })),
				}),
			),
		)

		const uploadUrl = await s3.getPresignedUploadUrl(buildS3Key(organizationId, taskId, fileName), contentType)

		logger.info({ taskId, fileName, artifactId, contentType }, 'Daemon upload created')

		return { artifactId, uploadUrl, transactionId }
	})
