import { Effect } from 'effect'

import { restoreArtifacts } from '../../../effects/artifacts/trash'
import { mapPostgresErrorToResponse } from '../../../effects/services/postgres/error-mapping'
import { PostgresDb } from '../../../effects/services/postgres/postgres-db.service'
import { effectOrpcBaseOrganizationRequired } from '../../effect-base'

export const restoreArtifactsProcedure = effectOrpcBaseOrganizationRequired.artifacts.restore.effect(function* ({
	input,
	context,
	errors,
}) {
	const postgres = yield* PostgresDb
	const { userId, organizationId } = context.auth
	const { taskId, artifactIds } = input

	return yield* postgres
		.transaction((tx) => restoreArtifacts(tx, { taskId, artifactIds, userId, organizationId }))
		.pipe(
			Effect.tap(() =>
				Effect.logInfo('Artifacts restored').pipe(
					Effect.annotateLogs({ taskId, count: artifactIds.length, userId, organizationId }),
				),
			),
			Effect.catchTags({
				InSharedFolderError: ({ message }) => Effect.fail(errors.BAD_REQUEST({ message, data: { message } })),
				ArtifactsNotFoundError: ({ message }) => Effect.fail(errors.NOT_FOUND({ message, data: { message } })),
				TaskNotFoundError: () => Effect.fail(errors.NOT_FOUND({ data: { message: 'Task not found' } })),
				TaskPermissionDeniedError: () =>
					Effect.fail(errors.FORBIDDEN({ message: 'Edit permission required to restore artifacts' })),
				PostgresDbQueryError: (error) => mapPostgresErrorToResponse(error, errors),
				PostgresDbTransactionError: (error) => mapPostgresErrorToResponse(error, errors),
			}),
		)
})
