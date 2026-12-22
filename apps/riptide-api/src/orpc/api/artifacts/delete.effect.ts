import { Effect } from 'effect'

import { deleteArtifacts } from '../../../effects/artifacts/trash'
import { mapPostgresErrorToResponse } from '../../../effects/services/postgres/error-mapping'
import { PostgresDb } from '../../../effects/services/postgres/postgres-db.service'
import { effectOrpcBaseOrganizationRequired } from '../../effect-base'

export const deleteArtifactsProcedure = effectOrpcBaseOrganizationRequired.artifacts.delete.effect(function* ({
	input,
	context,
	errors,
}) {
	const postgres = yield* PostgresDb
	const { userId, organizationId } = context.auth
	const { taskId, paths } = input

	return yield* postgres
		.transaction((tx) => deleteArtifacts(tx, { taskId, paths, userId, organizationId }))
		.pipe(
			Effect.tap(({ artifactIds }) =>
				Effect.logInfo('Artifacts deleted').pipe(
					Effect.annotateLogs({ taskId, count: artifactIds.length, userId, organizationId }),
				),
			),
			Effect.catchTags({
				ArtifactsNotFoundError: ({ message }) => Effect.fail(errors.NOT_FOUND({ message, data: { message } })),
				TaskNotFoundError: () => Effect.fail(errors.NOT_FOUND({ data: { message: 'Task not found' } })),
				TaskPermissionDeniedError: () =>
					Effect.fail(errors.FORBIDDEN({ message: 'Edit permission required to delete artifacts' })),
				PostgresDbQueryError: (error) => mapPostgresErrorToResponse(error, errors),
				PostgresDbTransactionError: (error) => mapPostgresErrorToResponse(error, errors),
			}),
		)
})
