import { checkIfDesignDocHasOpenQuestions } from '@humanlayer/ai/design-doc-open-questions'
import { sessions } from '@humanlayer/db/tables/sessions'
import { and, eq, sql } from 'drizzle-orm'
import { Effect } from 'effect'

import { saveArtifact } from '../../../effects/artifacts/save-artifact'
import { mapPostgresErrorToResponse } from '../../../effects/services/postgres/error-mapping'
import { getTransactionId, requireTaskEditPermission } from '../../../effects/services/postgres/helpers'
import { PostgresDb } from '../../../effects/services/postgres/postgres-db.service'
import { SlackService } from '../../../effects/services/slack/slack.service'
import { Sentry } from '../../../instrument'
import { MAX_TEXT_CONTENT_BYTES } from '../../../lib/constants'
import { normalizeSubpath } from '../../../lib/normalize-subpath'
import logger from '../../../logger'
import { effectOrpcBaseOrganizationRequired, requiresBillingEffectMiddleware } from '../../effect-base'

const DESIGN_DOCUMENT_TYPES: readonly string[] = ['design-discussion', 'design-prd', 'design-tdd']

export const upsertApiArtifactProcedure = effectOrpcBaseOrganizationRequired.artifacts.upsert
	.use(requiresBillingEffectMiddleware)
	.effect(function* ({ input, context, errors }) {
		const postgres = yield* PostgresDb
		const slack = yield* SlackService
		const { organizationId, userId } = context.auth
		const { taskId, content, frontmatter, sessionId, operationType, operationContents } = input

		const normalizedFileName = normalizeSubpath(input.fileName)
		const contentSizeBytes = Buffer.byteLength(content, 'utf8')

		if (contentSizeBytes > MAX_TEXT_CONTENT_BYTES) {
			return yield* Effect.fail(errors.BAD_REQUEST({ data: { message: 'Content exceeds maximum size' } }))
		}

		const upsertResult = yield* postgres
			.transaction((tx) =>
				Effect.gen(function* () {
					const task = yield* requireTaskEditPermission(tx, { taskId, userId, organizationId })

					const taskSlug = task.slug ?? ''
					// Someone chose this path, as with the CLI, so it is not a host's out-of-date copy.
					const saved = yield* saveArtifact(tx, {
						task: { ...task, slug: taskSlug },
						path: normalizedFileName,
						author: userId,
						content: { text: content, frontmatter: frontmatter ?? {} },
						newId: input.id,
						operation:
							operationType && operationContents
								? { type: operationType, contents: operationContents, sessionId }
								: undefined,
					})

					const transactionId = yield* getTransactionId(tx)
					return {
						artifactId: saved.artifactId,
						transactionId,
						created: saved.outcome === 'created',
						versionNumber: saved.versionNumber,
						taskSlug,
						resourceOwnerUserId: task.resource_owner_user_id ?? userId,
					}
				}),
			)
			.pipe(
				Effect.catchTags({
					InSharedFolderError: ({ message }) =>
						Effect.fail(errors.BAD_REQUEST({ message, data: { message } })),
					TaskNotFoundError: () => Effect.fail(errors.NOT_FOUND()),
					TaskPermissionDeniedError: () =>
						Effect.fail(
							errors.FORBIDDEN({
								data: { message: 'Edit permission required to create or update artifacts' },
							}),
						),
					PostgresDbQueryError: (error) => mapPostgresErrorToResponse(error, errors),
					PostgresDbTransactionError: (error) => mapPostgresErrorToResponse(error, errors),
				}),
			)

		const documentType = frontmatter?.type as string | undefined
		if (upsertResult.created) {
			yield* slack
				.dispatchArtifactEvent({
					organizationId,
					taskId,
					taskSlug: upsertResult.taskSlug || null,
					artifactId: upsertResult.artifactId,
					fileName: normalizedFileName,
					artifactType: documentType,
					resourceOwnerUserId: upsertResult.resourceOwnerUserId,
					actorUserId: userId,
					created: true,
					versionNumber: upsertResult.versionNumber,
				})
				.pipe(
					Effect.catchCause((cause) =>
						Effect.sync(() => {
							Sentry.captureException(cause, {
								tags: { error_type: 'slack_dispatch_defect' },
								extra: { organizationId, taskId, artifactId: upsertResult.artifactId },
							})
						}),
					),
					Effect.forkDetach({ startImmediately: true }),
				)
		}

		const publicUpsertResult = {
			artifactId: upsertResult.artifactId,
			transactionId: upsertResult.transactionId,
			created: upsertResult.created,
			versionNumber: upsertResult.versionNumber,
		}
		if (!documentType || !DESIGN_DOCUMENT_TYPES.includes(documentType) || !sessionId) {
			return publicUpsertResult
		}

		const matchingDesignSessions = yield* postgres
			.query(
				postgres.client
					.select({ id: sessions.id })
					.from(sessions)
					.where(
						and(
							eq(sessions.id, sessionId),
							eq(sessions.organization_id, organizationId),
							sql`(
								${sessions.labels} @> '[{"name":"rpi:design"}]'::jsonb
								OR ${sessions.labels} @> '[{"name":"rpi:design-prd"}]'::jsonb
								OR ${sessions.labels} @> '[{"name":"rpi:design-tdd"}]'::jsonb
							)`,
						),
					)
					.limit(1),
			)
			.pipe(Effect.catchTags({ PostgresDbQueryError: (error) => mapPostgresErrorToResponse(error, errors) }))

		if (matchingDesignSessions.length === 0) {
			return publicUpsertResult
		}

		return yield* Effect.tryPromise(() => Effect.runPromise(checkIfDesignDocHasOpenQuestions(content))).pipe(
			Effect.map((questionAnalysis) => ({
				...publicUpsertResult,
				designQuestionsResolved: questionAnalysis.numOpenQuestions === 0,
			})),
			Effect.catch((error) => {
				logger.error({ error, artifactId: upsertResult.artifactId }, 'Design question inference failed')
				return Effect.succeed(publicUpsertResult)
			}),
		)
	})
