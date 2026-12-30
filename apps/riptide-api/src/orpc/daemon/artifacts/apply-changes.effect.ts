import { Effect } from 'effect'

import { applyFolderChanges } from '../../../effects/artifacts/move-artifacts'
import { mapPostgresErrorToResponse } from '../../../effects/services/postgres/error-mapping'
import { PostgresDb } from '../../../effects/services/postgres/postgres-db.service'
import { normalizeSubpath } from '../../../lib/normalize-subpath'
import { effectOrpcDaemonBase, requiresDaemonBillingEffectMiddleware } from '../../effect-base'

export const daemonApplyArtifactChangesProcedure = effectOrpcDaemonBase.artifacts.applyChanges
	.use(requiresDaemonBillingEffectMiddleware)
	.effect(function* ({ input, context, errors }) {
		const postgres = yield* PostgresDb
		const { organizationId, userId } = context.auth
		const { taskId, sessionId, deletes } = input
		const moves = input.moves.map((move) => ({ ...move, to: normalizeSubpath(move.to) }))

		const applied = yield* postgres
			.transaction((tx) => applyFolderChanges(tx, { taskId, userId, organizationId, moves, deletes }))
			.pipe(
				Effect.catchTags({
					TaskNotFoundError: () => Effect.fail(errors.NOT_FOUND()),
					TaskPermissionDeniedError: () =>
						Effect.fail(errors.FORBIDDEN({ data: { message: 'Edit permission required' } })),
					// The transaction just read these artifacts, so this can't happen. Nothing was changed if it does.
					ArtifactsNotFoundError: (error) => Effect.die(error),
					// Moves into a shared folder were left out, and nothing else can be in one.
					InSharedFolderError: (error) => Effect.die(error),
					PostgresDbQueryError: (error) => mapPostgresErrorToResponse(error, errors),
					PostgresDbTransactionError: (error) => mapPostgresErrorToResponse(error, errors),
				}),
			)
		yield* Effect.logInfo('Applied the changes a session made in its task folder').pipe(
			Effect.annotateLogs({
				taskId,
				sessionId,
				moved: applied.moved.length,
				sentMoves: moves.length,
				sentDeletes: deletes.length,
				deleted: applied.deleted.length,
			}),
		)
		return applied
	})
