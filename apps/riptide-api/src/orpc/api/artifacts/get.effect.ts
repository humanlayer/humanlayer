import { Effect } from 'effect'

import { presignBlobDownload } from '../../../effects/artifacts/blob-storage'
import { findArtifactByPath } from '../../../effects/artifacts/find-artifact-by-path'
import { mapPostgresErrorToResponse } from '../../../effects/services/postgres/error-mapping'
import { requireTaskReadPermission } from '../../../effects/services/postgres/helpers'
import { PostgresDb } from '../../../effects/services/postgres/postgres-db.service'
import { effectOrpcBaseOrganizationRequired } from '../../effect-base'

export const getArtifactProcedure = effectOrpcBaseOrganizationRequired.artifacts.get.effect(function* ({
	input,
	context,
	errors,
}) {
	const postgres = yield* PostgresDb
	const { userId, organizationId } = context.auth
	const { taskId, fileName } = input

	const artifactRecord = yield* postgres
		.transaction((tx) =>
			Effect.gen(function* () {
				yield* requireTaskReadPermission(tx, { taskId, userId, organizationId })

				const foundArtifact = yield* findArtifactByPath(tx, {
					taskId,
					organizationId,
					path: fileName,
					includeDeleted: false,
				})
				if (!foundArtifact) {
					return yield* Effect.fail(errors.NOT_FOUND({ data: { message: 'Artifact not found' } }))
				}
				return foundArtifact
			}),
		)
		.pipe(
			Effect.catchTags({
				TaskNotFoundError: () => Effect.fail(errors.NOT_FOUND({ data: { message: 'Task not found' } })),
				PostgresDbQueryError: (error) => mapPostgresErrorToResponse(error, errors),
				PostgresDbTransactionError: (error) => mapPostgresErrorToResponse(error, errors),
			}),
		)

	if (artifactRecord.storage_type === 's3') {
		if (!artifactRecord.s3_key) {
			return yield* Effect.fail(errors.NOT_FOUND({ data: { message: 'Artifact not found' } }))
		}
		const downloadUrl = yield* presignBlobDownload(artifactRecord.s3_key, artifactRecord.content_type).pipe(
			Effect.mapError(() => errors.SERVICE_UNAVAILABLE({ data: { message: 'Failed to create download URL' } })),
		)
		return { storageType: 's3' as const, contentHash: artifactRecord.content_hash, downloadUrl }
	}

	return {
		storageType: 'postgres' as const,
		content: artifactRecord.content,
		contentHash: artifactRecord.content_hash,
	}
})
