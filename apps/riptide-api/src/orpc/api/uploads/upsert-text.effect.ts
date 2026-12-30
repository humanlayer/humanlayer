import { Effect } from 'effect'

import { saveArtifact } from '../../../effects/artifacts/save-artifact'
import { mapPostgresErrorToResponse } from '../../../effects/services/postgres/error-mapping'
import { getTransactionId, requireTaskEditPermission } from '../../../effects/services/postgres/helpers'
import { PostgresDb } from '../../../effects/services/postgres/postgres-db.service'
import { Sentry } from '../../../instrument'
import { MAX_TEXT_CONTENT_BYTES } from '../../../lib/constants'
import { normalizeSubpath } from '../../../lib/normalize-subpath'
import { effectOrpcBaseOrganizationRequired } from '../../effect-base'

export const upsertTextArtifactProcedure = effectOrpcBaseOrganizationRequired.uploads.upsertText.effect(function* ({
	input,
	context,
	errors,
}) {
	const postgres = yield* PostgresDb
	const { taskId, fileName: rawFileName, content } = input
	const { organizationId, userId } = context.auth

	const fileName = yield* Effect.try({
		try: () => normalizeSubpath(rawFileName),
		catch: () => errors.BAD_REQUEST({ data: { message: 'Invalid file name' } }),
	})

	// Validate content size (UTF-8 byte length) - handles multi-byte characters
	const contentBytes = Buffer.byteLength(content, 'utf8')
	if (contentBytes > MAX_TEXT_CONTENT_BYTES) {
		yield* Effect.fail(
			errors.BAD_REQUEST({
				data: { message: `Content size (${Math.round(contentBytes / 1024 / 1024)}MB) exceeds maximum of 10MB` },
			}),
		)
	}

	const txResult = yield* postgres
		.transaction((tx) =>
			Effect.gen(function* () {
				const task = yield* requireTaskEditPermission(tx, { taskId, userId, organizationId })
				const saved = yield* saveArtifact(tx, {
					task,
					path: fileName,
					author: userId,
					content: { text: content, type: 'text/plain' },
				})
				return {
					artifactId: saved.artifactId,
					txid: yield* getTransactionId(tx),
					created: saved.outcome === 'created',
				}
			}),
		)
		.pipe(
			Effect.tapError((e) => Effect.logError(e)),
			Effect.tapError((e) => Effect.sync(() => Sentry.captureException(e))),
			Effect.catchTags({
				InSharedFolderError: ({ message }) => Effect.fail(errors.BAD_REQUEST({ message, data: { message } })),
				TaskNotFoundError: () => Effect.fail(errors.NOT_FOUND()),
				TaskPermissionDeniedError: () =>
					Effect.fail(
						errors.FORBIDDEN({
							data: { message: 'You do not have permission to upload artifacts to this task' },
						}),
					),
				PostgresDbQueryError: (error) => mapPostgresErrorToResponse(error, errors),
				PostgresDbTransactionError: (error) => mapPostgresErrorToResponse(error, errors),
			}),
		)

	yield* Effect.logInfo(
		'Successfully inserted text artifact. task ID:',
		taskId,
		'fileName:',
		fileName,
		'created:',
		txResult.created,
		'artifact ID:',
		txResult.artifactId,
	)
	return { artifactId: txResult.artifactId, created: txResult.created, transactionId: txResult.txid }
})
