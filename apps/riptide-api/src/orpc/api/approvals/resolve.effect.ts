import { approvals } from '@humanlayer/db/tables/approvals'
import { sessions } from '@humanlayer/db/tables/sessions'
import { and, count, eq } from 'drizzle-orm'
import { Clock, Effect } from 'effect'

import { mapPostgresErrorToResponse } from '../../../effects/services/postgres/error-mapping'
import { getTransactionId } from '../../../effects/services/postgres/helpers'
import { PostgresDb } from '../../../effects/services/postgres/postgres-db.service'
import { Sentry } from '../../../instrument'
import {
	getSessionAccessControlLevel,
	hasRequiredSessionAccess,
	SessionAccessControl,
} from '../../../lib/session-multiplayer-prompting-auth'
import { effectOrpcBaseOrganizationRequired } from '../../effect-base'

/**
 * Resolve a pending approval (approve or deny).
 * Updates session status back to 'running' if no more pending approvals.
 *
 * Authorization:
 * - If approval has a task_id, user must have edit permission on the task
 * - If no task_id, user must be the resource_owner_user_id
 */
type ResolveApprovalOptions = Parameters<
	Parameters<typeof effectOrpcBaseOrganizationRequired.approvals.resolve.effect>[0]
>[0]

function* resolveApproval({
	input,
	context,
	errors,
}: ResolveApprovalOptions & { input: { expectedUpdatedAt?: string } }) {
	const postgres = yield* PostgresDb
	const { organizationId, userId } = context.auth
	const { approvalId, decision, comment, appliedSuggestions, expectedUpdatedAt } = input

	const result = yield* postgres
		.transaction((tx) =>
			Effect.gen(function* () {
				// Match the daemon's session-first lock so simultaneous decisions share one pending count.
				const [approval] = yield* tx.query(
					tx.client
						.select({ sessionId: sessions.id, sessionStatus: sessions.status })
						.from(approvals)
						.innerJoin(sessions, eq(approvals.session_id, sessions.id))
						.where(and(eq(approvals.id, approvalId), eq(approvals.organization_id, organizationId)))
						.for('no key update', { of: sessions }),
				)

				if (!approval) {
					return yield* Effect.fail(errors.NOT_FOUND())
				}

				const { sessionId } = approval

				// 2. Check session access permissions after taking the lock.
				const nowMillis = yield* Clock.currentTimeMillis
				const accessLevel = yield* getSessionAccessControlLevel(
					tx,
					{ organizationId, sessionId, actorUserId: userId },
					nowMillis,
				)
				if (!hasRequiredSessionAccess(accessLevel, SessionAccessControl.prompt)) {
					return yield* Effect.fail(errors.FORBIDDEN())
				}
				if (expectedUpdatedAt !== undefined && approval.sessionStatus !== 'needs_approval') {
					return { success: false, txid: yield* getTransactionId(tx) }
				}

				// 3. Only the matching pending approval can be resolved.
				const resolvedComment =
					decision === 'deny' && comment
						? `The user denied this tool call with feedback: ${comment}`
						: (comment ?? null)
				const [resolvedApproval] = yield* tx.query(
					tx.client
						.update(approvals)
						.set({
							status: decision === 'approve' ? 'approved' : 'denied',
							comment: resolvedComment,
							responded_at: BigInt(nowMillis),
							approved_by_user_id: userId,
							applied_suggestions: decision === 'approve' ? (appliedSuggestions ?? null) : null,
						})
						.where(
							and(
								eq(approvals.id, approvalId),
								eq(approvals.status, 'pending'),
								expectedUpdatedAt === undefined
									? undefined
									: eq(approvals.updated_at, BigInt(expectedUpdatedAt)),
							),
						)
						.returning({ id: approvals.id }),
				)
				if (!resolvedApproval) {
					// Existing clients treat an already-settled approval as success.
					return { success: expectedUpdatedAt === undefined, txid: yield* getTransactionId(tx) }
				}

				// 4. Check if any other pending approvals exist for this session
				const [pendingResult] = yield* tx.query(
					tx.client
						.select({ count: count() })
						.from(approvals)
						.where(
							and(
								eq(approvals.session_id, sessionId),
								eq(approvals.organization_id, organizationId),
								eq(approvals.status, 'pending'),
							),
						),
				)

				// 5. If no more pending approvals, set session back to running
				if (pendingResult && pendingResult.count === 0) {
					yield* tx.query(
						tx.client
							.update(sessions)
							.set({
								status: 'running',
								last_activity_at: BigInt(nowMillis),
							})
							.where(eq(sessions.id, sessionId)),
					)
				}

				const txid = yield* getTransactionId(tx)
				return { success: true, txid }
			}),
		)
		.pipe(
			Effect.tap(({ success }) =>
				Effect.logInfo('Approval resolution checked').pipe(
					Effect.annotateLogs({ approvalId, decision, success, userId }),
				),
			),
			Effect.tapError((e) => Effect.logError(e)),
			Effect.tapError((e) => Effect.sync(() => Sentry.captureException(e))),
			Effect.catchTags({
				SessionDoesNotExistError: () => Effect.fail(errors.NOT_FOUND()),
				PostgresDbQueryError: (error) => mapPostgresErrorToResponse(error, errors),
				PostgresDbTransactionError: (error) => mapPostgresErrorToResponse(error, errors),
			}),
		)

	return {
		success: result.success,
		transactionId: result.txid,
	}
}

export const resolveApprovalEffectProcedure =
	effectOrpcBaseOrganizationRequired.approvals.resolve.effect(resolveApproval)

export const resolveApprovalIfCurrentEffectProcedure =
	effectOrpcBaseOrganizationRequired.approvals.resolveIfCurrent.effect(function* (options) {
		const result = yield* resolveApproval(options)
		if (!result.success) {
			return yield* Effect.fail(
				options.errors.CONFLICT({ message: 'The approval or its session is no longer current.' }),
			)
		}
		return result
	})
