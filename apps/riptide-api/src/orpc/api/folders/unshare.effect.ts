import { Effect } from 'effect'

import { unshareFolder } from '../../../effects/artifacts/shared-folders'
import { mapPostgresErrorToResponse } from '../../../effects/services/postgres/error-mapping'
import { PostgresDb } from '../../../effects/services/postgres/postgres-db.service'
import { effectOrpcBaseOrganizationRequired } from '../../effect-base'

export const unshareFolderProcedure = effectOrpcBaseOrganizationRequired.folders.unshare.effect(function* ({
	input,
	context,
	errors,
}) {
	const postgres = yield* PostgresDb
	const { userId, organizationId } = context.auth
	const { taskId, name } = input

	return yield* postgres
		.transaction((tx) => unshareFolder(tx, { taskId, name, userId, organizationId }))
		.pipe(
			Effect.tap(() =>
				Effect.logInfo('Folder no longer shared with a task').pipe(
					Effect.annotateLogs({ taskId, userId, organizationId }),
				),
			),
			Effect.catchTags({
				SharedFolderNotFoundError: ({ message }) =>
					Effect.fail(errors.NOT_FOUND({ message, data: { message } })),
				TaskNotFoundError: () => Effect.fail(errors.NOT_FOUND({ data: { message: 'Task not found' } })),
				TaskPermissionDeniedError: () =>
					Effect.fail(errors.FORBIDDEN({ message: 'Edit permission required to stop sharing a folder' })),
				PostgresDbQueryError: (error) => mapPostgresErrorToResponse(error, errors),
				PostgresDbTransactionError: (error) => mapPostgresErrorToResponse(error, errors),
			}),
		)
})
