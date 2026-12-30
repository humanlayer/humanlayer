import { checkIfDesignDocHasOpenQuestions } from '@humanlayer/ai/design-doc-open-questions'
import { sessions } from '@humanlayer/db/tables/sessions'
import { and, eq, sql } from 'drizzle-orm'
import { Effect } from 'effect'

import { saveArtifact } from '../../../effects/artifacts/save-artifact'
import { OnboardingService } from '../../../effects/services/onboarding/onboarding.service'
import { getTransactionId, requireTaskEditPermission } from '../../../effects/services/postgres/helpers'
import { PostgresDb } from '../../../effects/services/postgres/postgres-db.service'
import { SlackService } from '../../../effects/services/slack/slack.service'
import { Sentry } from '../../../instrument'
import { MAX_TEXT_CONTENT_BYTES } from '../../../lib/constants'
import { normalizeSubpath } from '../../../lib/normalize-subpath'
import { stripNullBytes } from '../../../lib/strip-null-bytes'
import logger from '../../../logger'
import { daemonBase, requiresDaemonBillingMiddleware } from '../../base'

const DESIGN_QUESTION_RESOLUTION_DOCUMENT_TYPES: readonly string[] = ['design-discussion']

export const upsertArtifactProcedure = daemonBase.artifacts.upsert
	.use(requiresDaemonBillingMiddleware)
	.handler(async ({ input, context, errors }) => {
		const { id: clientId, taskId, fileName: rawFileName, sessionId, operationType } = input
		// Postgres rejects U+0000 in text and jsonb. Strip before hashing so content_hash
		// matches the stored content (see lib/strip-null-bytes.ts).
		const content = stripNullBytes(input.content)
		const operationContents = stripNullBytes(input.operationContents)
		const frontmatter = stripNullBytes(input.frontmatter)
		const fileName = normalizeSubpath(rawFileName)
		const { organizationId, userId } = context.auth
		const { services } = context
		const { db } = services

		// Validate content size (UTF-8 byte length) - handles multi-byte characters
		const contentBytes = Buffer.byteLength(content, 'utf8')
		if (contentBytes > MAX_TEXT_CONTENT_BYTES) {
			throw errors.BAD_REQUEST({
				data: { message: `Content size (${Math.round(contentBytes / 1024 / 1024)}MB) exceeds maximum of 10MB` },
			})
		}

		try {
			const txResult = await services.effectRuntime.runPromise(
				Effect.gen(function* () {
					const postgres = yield* PostgresDb
					return yield* postgres.transaction((tx) =>
						Effect.gen(function* () {
							const task = yield* requireTaskEditPermission(tx, { taskId, userId, organizationId })
							const saved = yield* saveArtifact(tx, {
								task,
								path: fileName,
								author: userId,
								content: { text: content, frontmatter: frontmatter ?? {} },
								isFromTaskFolder: true,
								knownMovedAway: input.knownMovedAway,
								newId: clientId,
								operation:
									operationType && operationContents
										? { type: operationType, contents: operationContents, sessionId }
										: undefined,
							})
							return {
								artifactId: saved.artifactId,
								txid: yield* getTransactionId(tx),
								created: saved.outcome === 'created',
								isStaleCopy: saved.outcome === 'stale copy',
								versionNumber: saved.versionNumber,
								resourceOwnerUserId: task.resource_owner_user_id ?? userId,
								taskSlug: task.slug,
							}
						}),
					)
				}).pipe(
					Effect.catchTags({
						InSharedFolderError: ({ message }) =>
							Effect.fail(errors.BAD_REQUEST({ message, data: { message } })),
						TaskNotFoundError: () => Effect.fail(errors.NOT_FOUND()),
						TaskPermissionDeniedError: () =>
							Effect.fail(
								errors.FORBIDDEN({ message: 'Edit permission required to create or update artifacts' }),
							),
					}),
				),
			)

			const output = {
				artifactId: txResult.artifactId,
				transactionId: txResult.txid,
				created: txResult.created,
				isStaleCopy: txResult.isStaleCopy,
				versionNumber: txResult.versionNumber,
			}
			if (output.isStaleCopy) return output

			// Fire-and-forget onboarding artifact milestones. Each method no-ops unless
			// the artifact matches its kind (design discussion >=2 versions, structure
			// outline written, or pr-description written), so detaching unconditionally
			// is safe. Failures are swallowed to Sentry and never affect the upsert.
			const onboardingSource = 'daemon.artifacts.upsert'
			const onboardingFrontmatterType = frontmatter?.type as string | undefined
			services.effectRuntime.runFork(
				Effect.gen(function* () {
					const onboarding = yield* OnboardingService
					// Day-3 (lite): design discussion iterated to >=2 versions.
					yield* onboarding.recordDesignDocIterated({
						resourceOwnerUserId: txResult.resourceOwnerUserId,
						artifactId: txResult.artifactId,
						taskId,
						fileName,
						frontmatterType: onboardingFrontmatterType,
						versionNumber: txResult.versionNumber,
					})
					// Day-7 (full): a structure-outline artifact was written.
					yield* onboarding.recordStructureOutlineCreated({
						resourceOwnerUserId: txResult.resourceOwnerUserId,
						artifactId: txResult.artifactId,
						taskId,
						fileName,
						frontmatterType: onboardingFrontmatterType,
					})
					// Day-10 (full): a pr-description artifact was written (implementation complete).
					yield* onboarding.recordImplementationComplete({
						resourceOwnerUserId: txResult.resourceOwnerUserId,
						artifactId: txResult.artifactId,
						taskId,
						fileName,
					})
				}).pipe(
					Effect.catch((err) =>
						Effect.sync(() => {
							Sentry.captureException(err, {
								tags: { error_type: 'onboarding_detached_failure', source: onboardingSource },
								extra: {
									userId: txResult.resourceOwnerUserId,
									artifactId: txResult.artifactId,
									source: onboardingSource,
								},
							})
						}),
					),
				),
			)

			if (txResult.created) {
				services.effectRuntime.runFork(
					Effect.gen(function* () {
						const slack = yield* SlackService
						yield* slack.dispatchArtifactEvent({
							organizationId,
							taskId,
							taskSlug: txResult.taskSlug,
							artifactId: txResult.artifactId,
							fileName,
							artifactType: onboardingFrontmatterType,
							resourceOwnerUserId: txResult.resourceOwnerUserId,
							actorUserId: userId,
							created: true,
							versionNumber: txResult.versionNumber,
						})
					}).pipe(
						Effect.catchCause((cause) =>
							Effect.gen(function* () {
								yield* Effect.logError('Slack daemon artifact dispatch defect', cause)
								yield* Effect.sync(() => {
									Sentry.captureException(cause, {
										tags: { error_type: 'slack_dispatch_defect' },
										extra: { organizationId, taskId, artifactId: txResult.artifactId },
									})
								})
							}),
						),
					),
				)
			}

			const documentType = frontmatter?.type as string | undefined
			if (!documentType || !DESIGN_QUESTION_RESOLUTION_DOCUMENT_TYPES.includes(documentType)) {
				return output
			}

			if (!sessionId) {
				return output
			}

			const [designSession] = await db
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
				.limit(1)

			if (!designSession) {
				return output
			}

			try {
				const questionCount = await Effect.runPromise(checkIfDesignDocHasOpenQuestions(content))
				return {
					...output,
					designQuestionsResolved: questionCount.numOpenQuestions === 0,
				}
			} catch (error) {
				logger.error({ error, artifactId: txResult.artifactId }, 'Design question inference failed')
				Sentry.addBreadcrumb({
					category: 'ai-inference',
					message: 'Design question inference failed during artifact upsert',
					level: 'error',
					data: {
						artifactId: txResult.artifactId,
						taskId,
					},
				})
				Sentry.captureException(error, {
					tags: { error_type: 'design_question_inference' },
					extra: {
						artifactId: txResult.artifactId,
						taskId,
					},
				})

				return output
			}
		} catch (error: unknown) {
			logger.error(error, 'Failed to upsert artifact')
			throw error
		}
	})
