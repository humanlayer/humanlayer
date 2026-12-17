import { artifacts } from '@humanlayer/db/tables/artifacts'
import { eq } from 'drizzle-orm'
import { Effect } from 'effect'

import { deleteArtifacts, restoreArtifacts } from '../../../effects/artifacts/trash'
import { mapPostgresErrorToResponse } from '../../../effects/services/postgres/error-mapping'
import { PostgresDb } from '../../../effects/services/postgres/postgres-db.service'
import { Sentry } from '../../../instrument'
import { effectOrpcBaseOrganizationRequired } from '../../effect-base'

/** Deletes or restores one artifact by ID. Older clients use it; newer ones call artifacts.delete and restore. */
export const updateArtifactDeletionStatusProcedure =
	effectOrpcBaseOrganizationRequired.artifacts.updateDeletionStatus.effect(function* ({ input, context, errors }) {
		const postgres = yield* PostgresDb
		const { userId, organizationId } = context.auth
		const action = input.isDeleted ? 'delete' : 'restore'

		return yield* postgres
			.transaction((tx) =>
				Effect.gen(function* () {
					const [artifact] = yield* tx.query(
						tx.client.select().from(artifacts).where(eq(artifacts.id, input.artifactId)).limit(1),
					)

					if (!artifact) {
						return yield* Effect.fail(errors.NOT_FOUND({ data: { message: 'Artifact not found' } }))
					}

					const taskId = artifact.task_id
					if (!taskId) {
						return yield* Effect.fail(errors.NOT_FOUND({ data: { message: 'Artifact not found' } }))
					}

					const request = { taskId, artifactIds: [artifact.id], userId, organizationId }
					const { transactionId } = yield* input.isDeleted
						? deleteArtifacts(tx, request)
						: restoreArtifacts(tx, request)
					return { success: true, transactionId }
				}),
			)
			.pipe(
				Effect.tap(() =>
					Effect.logInfo(input.isDeleted ? 'Artifact deleted (tombstoned)' : 'Artifact restored').pipe(
						Effect.annotateLogs({ artifactId: input.artifactId, userId, isDeleted: input.isDeleted }),
					),
				),
				Effect.tapError((e) => Effect.logError(e)),
				Effect.tapError((e) => Effect.sync(() => Sentry.captureException(e))),
				Effect.catchTags({
					InSharedFolderError: ({ message }) =>
						Effect.fail(errors.BAD_REQUEST({ message, data: { message } })),
					ArtifactsNotFoundError: () =>
						Effect.fail(errors.NOT_FOUND({ data: { message: 'Artifact not found' } })),
					// Not "task not found", which would say that the artifact exists.
					TaskNotFoundError: () => Effect.fail(errors.NOT_FOUND({ data: { message: 'Artifact not found' } })),
					TaskPermissionDeniedError: () =>
						Effect.fail(
							errors.FORBIDDEN({ data: { message: `Edit permission required to ${action} artifacts` } }),
						),
					PostgresDbQueryError: (error) => mapPostgresErrorToResponse(error, errors),
					PostgresDbTransactionError: (error) => mapPostgresErrorToResponse(error, errors),
				}),
			)
	})
