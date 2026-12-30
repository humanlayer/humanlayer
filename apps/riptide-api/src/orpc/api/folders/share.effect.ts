import { Effect } from 'effect'

import { shareFolder } from '../../../effects/artifacts/shared-folders'
import { mapPostgresErrorToResponse } from '../../../effects/services/postgres/error-mapping'
import { PostgresDb } from '../../../effects/services/postgres/postgres-db.service'
import { normalizeSubpath } from '../../../lib/normalize-subpath'
import { effectOrpcBaseOrganizationRequired } from '../../effect-base'

export const shareFolderProcedure = effectOrpcBaseOrganizationRequired.folders.share.effect(function* ({
	input,
	context,
	errors,
}) {
	const postgres = yield* PostgresDb
	const { userId, organizationId } = context.auth
	const { sourceTaskId, taskId, name } = input
	const sourcePath = normalizeSubpath(input.sourcePath.replace(/\/$/, ''))

	return yield* postgres
		.transaction((tx) => shareFolder(tx, { sourceTaskId, sourcePath, taskId, name, userId, organizationId }))
		.pipe(
			Effect.tap(({ sharedFolderId }) =>
				Effect.logInfo('Folder shared with another task').pipe(
					Effect.annotateLogs({ sharedFolderId, sourceTaskId, taskId, userId, organizationId }),
				),
			),
			Effect.catchTags({
				FolderNotSharedError: ({ message }) => Effect.fail(errors.BAD_REQUEST({ message, data: { message } })),
				TaskNotFoundError: (error) => {
					const which = error.taskId === taskId ? 'Task' : 'Source task'
					const message = `${which} not found, or you cannot open it`
					return Effect.fail(errors.NOT_FOUND({ message, data: { message } }))
				},
				TaskPermissionDeniedError: () =>
					Effect.fail(
						errors.FORBIDDEN({ message: 'Edit permission required to share a folder with a task' }),
					),
				PostgresDbQueryError: (error) => mapPostgresErrorToResponse(error, errors),
				PostgresDbTransactionError: (error) => mapPostgresErrorToResponse(error, errors),
			}),
		)
})
