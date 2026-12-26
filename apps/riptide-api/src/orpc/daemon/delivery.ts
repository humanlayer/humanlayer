import { sessions } from '@humanlayer/db/tables/sessions'
import { tasks } from '@humanlayer/db/tables/tasks'
import type { DeliveryAction } from '@humanlayer/riptide-api-contract/daemon/delivery'
import { decodeDelivery, deliveryReviewVerdict, sameDeliveryHeads } from '@humanlayer/schemas/zod/automatic-delivery'
import { and, asc, eq, exists, inArray, or, sql } from 'drizzle-orm'
import { Effect } from 'effect'

import {
	claimTaskDelivery,
	completeTaskDelivery,
	DELIVERY_LEASE_MS,
	deliveryContext,
	handoffStillAuthorized,
	lockDeliveryTask,
} from '../../db/automatic-delivery'
import {
	reserveDeliveryBlockerAlerts,
	reserveTaskAttentionAlert,
	type SlackBlockerDispatch,
} from '../../db/delivery-blocker-alerts'
import {
	PR_OBSERVATION_BLOCKERS,
	completeImplementationInspection,
	readTaskReconciliation,
	reconcileImplementation,
} from '../../db/implementation-reconciliation'
import { enrollProjectDelivery } from '../../db/project-delivery'
import { activeTaskAttention } from '../../db/task-attention'
import { lockDueTaskAttention } from '../../db/task-attention'
import { TaskDiffService } from '../../effects/services/task-diff-durable-streams/task-diff-durable-streams.service'
import { Sentry } from '../../instrument'
import { dispatchDeliveryAlerts } from '../../lib/dispatch-delivery-alerts'
import { reconcileImplementationTask } from '../../lib/implementation-reconciliation-events'
import { daemonBase, requiresDaemonBillingMiddleware } from '../base'

export const claimDeliveryProcedure = daemonBase.delivery.claim
	.use(requiresDaemonBillingMiddleware)
	.handler(async ({ input, context }) => {
		const { organizationId, userId, hostId } = context.auth
		const { db, effectRuntime } = context.services
		const { action, alerts } = await db.transaction(async (tx) => {
			const waitingAlerts: SlackBlockerDispatch[] = []
			const withTaskAttention = async (action: DeliveryAction | null) => {
				const now = Date.now()
				const due = await lockDueTaskAttention(tx, { organizationId, userId, hostId }, now)
				const authored = due ? await reserveTaskAttentionAlert(tx, due, hostId, now) : []
				return { action, alerts: [...waitingAlerts, ...authored] }
			}
			const now = Date.now()
			const delivery = tasks.automatic_delivery
			const reconciliation = tasks.implementation_reconciliation
			const managed = or(
				sql`${delivery} ->> 'hostId' = ${hostId}`,
				and(sql`${delivery} is null`, sql`${tasks.delivery_snapshot} ->> 'mode' in ('pr-only', 'merge')`),
			)
			const legacy = and(
				or(
					and(
						sql`${reconciliation} #>> '{decision,status}' = 'verifying'`,
						sql`${reconciliation} #>> '{decision,hostId}' = ${hostId}`,
					),
					and(
						sql`${reconciliation} #>> '{decision,reason}' = 'verification-expired'`,
						sql`${reconciliation} ->> 'inspectionAttempts' = '0'`,
						sql`${reconciliation} ->> 'wakeAt' is null`,
					),
					input.supportsObservation
						? and(
								sql`${reconciliation} #>> '{decision,status}' = 'blocked'`,
								inArray(
									sql<string>`${reconciliation} #>> '{decision,reason}'`,
									PR_OBSERVATION_BLOCKERS,
								),
								sql`coalesce((${reconciliation} ->> 'observeAfter')::bigint, 0) <= ${now}`,
							)
						: undefined,
				),
				sql`(${reconciliation} -> 'lease' is null or
					(${reconciliation} #>> '{lease,expiresAt}')::bigint <= ${now})`,
				exists(
					tx
						.select({ id: sessions.id })
						.from(sessions)
						.where(
							and(
								eq(sessions.task_id, tasks.id),
								eq(sessions.organization_id, organizationId),
								eq(sessions.resource_owner_user_id, userId),
								eq(sessions.host_id, hostId),
								eq(sessions.archived, false),
							),
						),
				),
			)
			const scope = and(
				eq(tasks.organization_id, organizationId),
				eq(tasks.resource_owner_user_id, userId),
				eq(tasks.archived, false),
				eq(tasks.is_draft, false),
				or(managed, legacy),
			)
			// Give managed work the same wait budget as a verification lease, then
			// select both lanes by age or deadline. A renewed lease moves behind waiting work.
			const priority = sql`case when ${legacy} then coalesce(
				(${reconciliation} #>> '{decision,deadlineAt}')::bigint,
				(${reconciliation} ->> 'observeAfter')::bigint,
				(${reconciliation} #>> '{blockerAlert,openedAt}')::bigint,
				${tasks.created_at}
			) else coalesce((${delivery} ->> 'managedAt')::bigint, ${tasks.created_at}) + ${DELIVERY_LEASE_MS} end`
			const candidates = await tx
				.select({ id: tasks.id })
				.from(tasks)
				.where(scope)
				.orderBy(asc(priority), asc(tasks.id))
			for (const { id } of candidates) {
				// Recheck eligibility after concurrent claims and lock only tasks this poll examines.
				const [candidate] = await tx
					.select({
						task: tasks,
						canManage: sql<boolean>`coalesce(${managed}, false)`,
						canInspect: sql<boolean>`coalesce(${legacy}, false)`,
					})
					.from(tasks)
					.where(and(scope, eq(tasks.id, id)))
					.for('no key update', { skipLocked: true })
				if (!candidate) continue
				const { task, canManage, canInspect } = candidate
				if (canManage) {
					await enrollProjectDelivery(tx, task, hostId)
					if (decodeDelivery(task.automatic_delivery)?.hostId === hostId) {
						const action = await claimTaskDelivery(
							tx,
							task,
							input.supportsObservation === true,
							input.supportsMergedPublicationRecovery === true,
							input.supportsGithubCheckRetry === true,
						)
						if (action && action.kind !== 'observe') return withTaskAttention(action)
						const updated = await lockDeliveryTask(tx, task.id, organizationId)
						if (!updated) continue
						if (!waitingAlerts.length)
							waitingAlerts.push(
								...(await reserveDeliveryBlockerAlerts(tx, updated, { checkReminder: !action })),
							)
						if (action) return withTaskAttention(action)
					}
				}
				if (canInspect) {
					const action = await reconcileImplementation(tx, task, { hostId })
					if (!waitingAlerts.length) waitingAlerts.push(...(await reserveDeliveryBlockerAlerts(tx, task)))
					if (action) return withTaskAttention(action)
				}
			}
			return withTaskAttention(null)
		})
		if (alerts.length)
			effectRuntime.runFork(
				Effect.tryPromise(() => dispatchDeliveryAlerts(db, effectRuntime, alerts)).pipe(
					Effect.catchCause((cause) =>
						Effect.sync(() => {
							Sentry.captureException(cause, { tags: { error_type: 'delivery_alert_dispatch' } })
						}),
					),
				),
			)
		return { action }
	})

export const completeDeliveryProcedure = daemonBase.delivery.complete
	.use(requiresDaemonBillingMiddleware)
	.handler(async ({ input, context, errors }) => {
		const { organizationId, userId, hostId } = context.auth
		const result = await context.services.db.transaction(async (tx) => {
			const task = await lockDeliveryTask(tx, input.taskId, organizationId)
			if (!task) throw errors.NOT_FOUND()
			if (task.resource_owner_user_id !== userId) throw errors.FORBIDDEN()
			const reconciliation = readTaskReconciliation(task)
			if (reconciliation.lease?.id === input.leaseId) {
				if (reconciliation.lease.hostId !== hostId) throw errors.FORBIDDEN()
				const accepted = await completeImplementationInspection(tx, task, { ...input, hostId })
				const recoverPublication =
					accepted &&
					reconciliation.lease.kind !== 'observe' &&
					input.inspectionIssue === 'pr-missing' &&
					task.auto_advance_implementation_to_pr
				return {
					accepted,
					archived: false,
					alerts: recoverPublication ? [] : await reserveDeliveryBlockerAlerts(tx, task),
					recoverPublication,
				}
			}
			const delivery = decodeDelivery(task.automatic_delivery)
			if (!delivery) return { accepted: false, archived: false, alerts: [] }
			if (delivery.hostId !== hostId) throw errors.FORBIDDEN()
			const observation = delivery.lease?.kind === 'observe' && delivery.lease.id === input.leaseId
			const accepted = await completeTaskDelivery(
				tx,
				task,
				input.leaseId,
				input.heads,
				input.error,
				input.recoveredCommits,
			)
			const updated = await lockDeliveryTask(tx, task.id, organizationId)
			const alerts =
				accepted && updated && (observation || decodeDelivery(updated.automatic_delivery)?.manualMergeNotice)
					? await reserveDeliveryBlockerAlerts(tx, updated, { checkReminder: true })
					: []
			return { accepted, archived: updated?.archived === true, alerts }
		})
		await dispatchDeliveryAlerts(context.services.db, context.services.effectRuntime, result.alerts)
		if (result.recoverPublication)
			await reconcileImplementationTask(context.services.db, context.services.effectRuntime, {
				taskId: input.taskId,
				organizationId,
			})
		if (result.archived)
			context.services.effectRuntime.runFork(
				Effect.gen(function* () {
					const taskDiff = yield* TaskDiffService
					yield* taskDiff.deleteTaskDiffStreams({ organizationId, taskId: input.taskId })
				}),
			)
		return { accepted: result.accepted }
	})
export const validateDeliveryProcedure = daemonBase.delivery.validate
	.use(requiresDaemonBillingMiddleware)
	.handler(async ({ input, context }) => {
		return context.services.db.transaction(async (tx) => {
			const task = await lockDeliveryTask(tx, input.taskId, context.auth.organizationId)
			if (!task || task.archived || task.resource_owner_user_id !== context.auth.userId)
				return { authorized: false }
			const delivery = decodeDelivery(task.automatic_delivery)
			if (
				!delivery ||
				delivery.authorizedBy !== task.resource_owner_user_id ||
				delivery.hostId !== context.auth.hostId ||
				delivery.mode !== 'merge' ||
				delivery.phase !== 'merge' ||
				delivery.lease?.id !== input.leaseId ||
				delivery.lease.kind !== 'merge' ||
				(delivery.githubCheckRetryStarted && (!delivery.lease.githubCheckRetry || activeTaskAttention(task))) ||
				delivery.lease.expiresAt < Date.now()
			)
				return { authorized: false }
			const snapshot = await deliveryContext(tx, task, delivery)
			const review = delivery.reviews.at(-1)
			return {
				authorized:
					snapshot.allIdle &&
					(!delivery.observedHandoffRecovery ||
						(await handoffStillAuthorized(tx, task, delivery, snapshot))) &&
					!snapshot.untracked &&
					snapshot.revision === delivery.lease.revision &&
					review !== undefined &&
					deliveryReviewVerdict(review) === 'clean' &&
					sameDeliveryHeads(review.heads, delivery.heads),
			}
		})
	})
