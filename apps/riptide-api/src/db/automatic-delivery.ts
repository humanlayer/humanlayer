import { createHash } from 'node:crypto'

import { approvals } from '@humanlayer/db/tables/approvals'
import { artifacts } from '@humanlayer/db/tables/artifacts'
import { conversationEvents, conversationEventSelectSchema } from '@humanlayer/db/tables/conversation-events'
import { onlineHosts } from '@humanlayer/db/tables/online-hosts'
import { queuedMessages } from '@humanlayer/db/tables/queued-messages'
import { sessionRepositories } from '@humanlayer/db/tables/session-repositories'
import { sessions } from '@humanlayer/db/tables/sessions'
import { tasks } from '@humanlayer/db/tables/tasks'
import type { DeliveryAction } from '@humanlayer/riptide-api-contract/daemon/delivery'
import {
	decodeDelivery,
	describeManualMergeOffer,
	ManualMergeChoiceSchema,
	DELIVERY_CHECKOUT_BLOCKER,
	DELIVERY_DIAGNOSIS_LABEL,
	DELIVERY_DIAGNOSIS_MODEL,
	deliveryReviewVerdict,
	sameDeliveryHeads,
	type AutomaticDelivery,
	type DeliveryCommit,
	type DeliveryHead,
	type DeliveryReview,
	type DeliveryTarget,
	type PostMergeReview,
	type PostMergeReviewInputSchema,
} from '@humanlayer/schemas/zod/automatic-delivery'
import { findHostModelCatalogEntry, HostModelCatalogSchema } from '@humanlayer/schemas/zod/model-catalog'
import * as Sentry from '@sentry/node'
import { and, desc, eq, gt, inArray, notInArray } from 'drizzle-orm'
import type { PgDatabase } from 'drizzle-orm/pg-core'
import type { PostgresJsQueryResultHKT } from 'drizzle-orm/postgres-js'
import { uuidv7 } from 'uuidv7'
import type { z } from 'zod/v4'

import { archiveTaskRows } from './archive-idle-task'
import { createSessionForLaunch } from './create-session-for-launch'
import { activeTaskAttention } from './task-attention'

type Tx = PgDatabase<PostgresJsQueryResultHKT>
export type DeliveryTransaction = Tx
type Task = typeof tasks.$inferSelect
type Session = typeof sessions.$inferSelect

export const DELIVERY_LEASE_MS = 120_000
const ATTENTION_OBSERVATION_INTERVAL_MS = 60_000
const DIAGNOSIS_HOST_MAX_AGE_MS = 120_000
const AWAITING_IMPLEMENTATION_HANDOFF =
	'Implementation stopped without the Describe PR handoff. Check the latest result before publication.'
// The daemon probes every 30 minutes. Allow time for a slow probe and its next heartbeat.
const DIAGNOSIS_CATALOG_MAX_AGE_MS = 45 * 60_000

export async function lockDeliveryTask(tx: Tx, taskId: string, organizationId: string) {
	const [task] = await tx
		.select()
		.from(tasks)
		.where(and(eq(tasks.id, taskId), eq(tasks.organization_id, organizationId)))
		.for('no key update')
	return task
}

export async function latestDeliveryMessage(tx: Tx, organizationId: string, sessionId: string) {
	const [message] = await tx
		.select({
			id: conversationEvents.id,
			role: conversationEvents.role,
			content: conversationEvents.content,
			nextStep: conversationEvents.next_step_suggestion,
		})
		.from(conversationEvents)
		.where(
			and(
				eq(conversationEvents.organization_id, organizationId),
				eq(conversationEvents.session_id, sessionId),
				eq(conversationEvents.event_type, 'message'),
				inArray(conversationEvents.role, ['user', 'assistant']),
			),
		)
		.orderBy(desc(conversationEvents.created_at), desc(conversationEvents.id))
		.limit(1)
	if (!message) return
	return {
		...message,
		nextStep: conversationEventSelectSchema.shape.next_step_suggestion.safeParse(message.nextStep).data,
	}
}

function hasImplementationHandoff(message: Awaited<ReturnType<typeof latestDeliveryMessage>>) {
	if (message?.role !== 'assistant' || !message.content) return false
	const blocks = message.content.trimEnd().replaceAll('\r\n', '\n').split('\n\n')
	const artifactLink = /^You can view the (?:plan|structure outline) here: \[[^\]\n]+\]\([^\n]+\)$/
	if (blocks.at(-2) === '---' && artifactLink.test(blocks.at(-1) ?? '')) blocks.splice(-2)
	const [heading, instruction, command] = blocks.slice(-3)
	return (
		heading?.toLowerCase() === '### next steps' &&
		instruction === 'To create a PR, use the button below, or create a new session with the following command:' &&
		(command === '```\n/rpi:describe-pr\n```' || command === '```text\n/rpi:describe-pr\n```')
	)
}

export async function deliveryContext(tx: Tx, task: Task, delivery: AutomaticDelivery) {
	const history = await tx
		.select()
		.from(sessions)
		.where(and(eq(sessions.task_id, task.id), eq(sessions.organization_id, task.organization_id)))
		.for('no key update')
	const pending = await tx
		.select({ id: queuedMessages.id })
		.from(queuedMessages)
		.where(
			and(
				eq(queuedMessages.task_id, task.id),
				eq(queuedMessages.organization_id, task.organization_id),
				eq(queuedMessages.status, 'pending'),
			),
		)
	const repos = await tx
		.select()
		.from(sessionRepositories)
		.where(
			and(
				eq(sessionRepositories.task_id, task.id),
				eq(sessionRepositories.organization_id, task.organization_id),
			),
		)
	const external = history.filter((session) => !delivery.deliverySessionIds.includes(session.id))
	const revision = JSON.stringify(
		external
			.map((session) => [
				session.id,
				session.status,
				String(session.last_activity_at),
				session.archived,
				String(session.created_at),
				session.num_events,
				session.prompt,
				session.working_directory,
				session.host_id,
			])
			.sort(),
	)
	const allIdle =
		history.every((session) => ['ready_for_input', 'failed', 'lost', 'interrupted'].includes(session.status)) &&
		pending.length === 0
	const untracked = repos.some(
		(repo) =>
			!repo.repo_full_name ||
			!repo.branch ||
			repo.host_id !== delivery.hostId ||
			!delivery.targets.some(
				(target) =>
					target.repository.toLowerCase() === repo.repo_full_name &&
					target.directory === repo.local_path &&
					(target.branch === repo.branch || target.base === repo.branch),
			),
	)
	return { history, revision: JSON.stringify([revision, task.ticket_description]), allIdle, untracked }
}

export async function saveDelivery(
	tx: Tx,
	task: Task,
	delivery: AutomaticDelivery,
	options: { preserveActivity?: boolean } = {},
) {
	await tx
		.update(tasks)
		.set({
			automatic_delivery: delivery,
			updated_at: options.preserveActivity ? task.updated_at : BigInt(Date.now()),
		})
		.where(eq(tasks.id, task.id))
}

const DESCRIBE_STOPPED = 'Describe PR stopped or exceeded its 30-minute deadline. Check the session before resuming.'
const CONTINUATION_STOPPED = 'Managed continuation failed or exceeded its 30-minute bound.'

async function supportsAttentionDiagnosis(
	tx: Tx,
	task: Task,
	delivery: AutomaticDelivery,
	source: Session,
	previous: Session | undefined,
) {
	// Keep the diagnostic on the task's established owner, host and Codex provider.
	if (
		delivery.mode === 'archive-only' ||
		delivery.authorizedBy !== task.resource_owner_user_id ||
		source.created_by !== delivery.authorizedBy ||
		source.resource_owner_user_id !== task.resource_owner_user_id ||
		source.host_id !== delivery.hostId ||
		source.coding_agent !== 'codelayer' ||
		source.provider !== 'codex'
	)
		return false

	const lastReview = delivery.reviews.at(-1)
	const unclear =
		delivery.attention === 'Delivery requires attention.' ||
		(delivery.attention === 'Review is uncertain or blocked.' &&
			lastReview?.verdict === 'uncertain' &&
			lastReview.humanCheckpointsSatisfied &&
			lastReview.findings.length === 0) ||
		(delivery.attention === CONTINUATION_STOPPED &&
			previous?.status === 'failed' &&
			!previous.error_reason &&
			!previous.error_message)
	if (!unclear) return false

	const now = Date.now()
	const [host] = await tx
		.select({ models: onlineHosts.supported_models })
		.from(onlineHosts)
		.where(
			and(
				eq(onlineHosts.host_id, delivery.hostId),
				eq(onlineHosts.user_id, delivery.authorizedBy),
				eq(onlineHosts.organization_id, task.organization_id),
				eq(onlineHosts.status, 'online'),
				gt(onlineHosts.last_seen, BigInt(now - DIAGNOSIS_HOST_MAX_AGE_MS)),
			),
		)
	const catalog = HostModelCatalogSchema.safeParse(host?.models).data
	if (!catalog || now - catalog.probedAt > DIAGNOSIS_CATALOG_MAX_AGE_MS) return false
	const entry = findHostModelCatalogEntry(catalog, 'codex', DELIVERY_DIAGNOSIS_MODEL)
	return entry?.value === DELIVERY_DIAGNOSIS_MODEL && !entry.hidden && entry.effortLevels.includes('high')
}

function attentionDiagnosisPrompt(delivery: AutomaticDelivery, source: Session, previous: Session | undefined) {
	const lastReview = delivery.reviews.at(-1)
	return JSON.stringify({
		blocker: delivery.attention,
		implementationStatus: source.status,
		continuationStatus: previous?.status,
		continuationKind:
			delivery.managedSessionId && previous?.id === delivery.managedSessionId
				? previous.title?.split(':', 1)[0]
				: undefined,
		latestReview: lastReview &&
			sameDeliveryHeads(lastReview.heads, delivery.heads) && {
				verdict: lastReview.verdict,
				humanCheckpointsSatisfied: lastReview.humanCheckpointsSatisfied,
				evidence: lastReview.evidence.slice(0, 1200),
			},
	})
}

async function launchDeliverySession(
	tx: Tx,
	task: Task,
	delivery: AutomaticDelivery,
	source: Session,
	kind: 'pr' | 'review' | 'repair' | 'attention',
	previous?: Session,
) {
	const id = uuidv7()
	const useSolDiagnosis =
		kind === 'attention' && (await supportsAttentionDiagnosis(tx, task, delivery, source, previous))
	const safety =
		'Honor AGENTS.md, repository/company policy and required human checkpoints. You are a task worker: do not execute merges, enable GitHub auto-merge, archive tasks, delete worktrees or change credentials/permissions. The owning daemon handles explicitly authorized delivery. Worker restrictions do not themselves forbid the daemon from merging. Stop and report real blockers; never reset the delivery budget.'
	const targets = JSON.stringify(delivery.heads.length ? delivery.heads : delivery.targets)
	let prompt: string
	if (kind === 'pr') {
		const publicationAuthorization =
			'The task owner has already authorized publishing the specified task branches and opening or updating their PRs against the specified bases. Reuse that authorization without asking again for those actions. Keep any separate required human checkpoints.'
		prompt = delivery.recoveredCommits
			? `Implementation stopped after leaving these verified commits: ${JSON.stringify(delivery.recoveredCommits)}. Verify each clean checkout, local SHA, branch, and PR identity again. Fast-forward the existing remote branch to its verified SHA if needed, or push that same task branch if it has never been published. Use the stock rpi:describe-pr skill to reuse the existing PR or open one if absent for the specified branch and base. Do not create, amend or rewrite commits, create a different task branch, or force-push. Stop and report drift or ambiguity. ${publicationAuthorization} ${safety}`
			: `Use the stock rpi:describe-pr skill to commit/push implementation and open or update the task PRs for ${targets}. ${publicationAuthorization} ${safety}`
	} else if (kind === 'repair')
		prompt = `Repair the verified PR-related P0/P1/P2 findings in this independent review: ${JSON.stringify(delivery.reviews.at(-1))}. First verify each PR is still open at its reviewed head; if it is already merged or changed independently, stop and report a follow-up instead of editing it. Run affected checks, self-review, commit and push to the existing branches. Resolve GitHub conversations only when the finding is verified fixed; retain evidence for disputed or unrelated findings. Do not claim an independent review of your own repairs. ${safety}`
	else if (useSolDiagnosis) prompt = attentionDiagnosisPrompt(delivery, source, previous)
	else if (kind === 'attention')
		prompt = `Main recovery/attention: delivery stopped: ${delivery.attention}. This is the only automatic diagnostic recovery attempt. Inspect task artifacts and GitHub, diagnose the blocker and report concrete recovery instructions in a task artifact. Use an available authorized notification route for a blocker needing owner attention; report notification failure. Do not use an owner CLI login, override policy, merge or restart delivery. Status snapshot: ${JSON.stringify(delivery)}. ${safety}`
	else {
		const example = JSON.stringify({
			sessionId: id,
			source: 'local-qa',
			verdict: 'clean',
			automaticMergeAllowed: true,
			humanCheckpointsSatisfied: true,
			heads: delivery.heads,
			findings: [],
			evidence: 'Actual checks, reviewed SHAs, review source/fallback reason and policy assessment',
		})
		prompt = `Delivery mode: ${delivery.mode}. In pr-only mode, the later manual merge is expected; it is not itself a missing prerequisite for technical QA. automaticMergeAllowed may be false in that mode. humanCheckpointsSatisfied covers human checkpoints required before this delivery stage, not the future manual merge. Independently review the complete diff, tests and existing PR reviews/conversations for ${targets}. This is pass ${delivery.passes} of at most three. You are a fresh session, not the implementer/repairer. Use completed current-head automatic review if configured and available; otherwise perform local QA yourself. Do not edit source, commit or push. Verify findings and their PR relevance; related P0/P1/P2 require repair. Unrelated verified P2/P3 remain linked in evidence for follow-up. Unrelated P0/P1, uncertainty, incomplete applicable verification, and missing human checkpoints require attention. In PR-only mode, set optionalTestGaps to a list of explicitly optional checks only when they are the sole reason for a blocked verdict. Leave it absent for a failed check, required verification, a missing approval, or any other blocker. Read task/repository/company policy: automaticMergeAllowed describes the owning daemon's merge authority, not your own worker role. Do not infer a missing human approval from task opt-in. Use the artifact write tool to save one complete JSON document in the task artifacts directory as delivery-review-${id}.json. The existing daemon sync authenticates the report; do not use or copy an owner CLI login. Shape: ${example}. source is automatic or local-qa; verdict is clean, repair, uncertain or blocked. findings contain priority (P0/P1/P2/P3), verified, related and reproducible detail/permalink. Set both policy booleans truthfully and include actual checks/failures and unresolved material findings in evidence. Never invent a pass. ${safety}`
	}
	if (kind === 'review') {
		prompt +=
			' If a GitHub Actions job appears to have failed before starting, inspect the run or check annotations for the exact PR head. A red status alone cannot confirm billing. When GitHub confirms that a payment issue or spending limit prevented jobs from starting, immediately run the relevant tests, builds, lint and type checks supported by the authorized local host on that exact head, including portable steps from other matrix jobs. Independently run the checks even if implementation already ran them. Do not wait for hosted CI to recover.'
		prompt +=
			' In the task review evidence, include the GitHub run or annotation, affected jobs, tested SHA, host OS, commands, results and skipped coverage with reasons. When meaningful local checks pass, and all other review requirements are met, return a clean review and treat skipped platform and hosted-only coverage as gaps. Report any actual hosted requirement that still gates merge separately from technical PR readiness. Keep both policy booleans accurate and preserve GitHub protections, explicit project policy and human approvals. If a local check fails, no meaningful check can run, or the hosted result is explicitly required for review, report the specific outstanding requirement.'
		prompt +=
			' For a single-target merge task, include githubCheckBlockers as exact {workflow, job} name pairs only when Actions jobs that ran and failed on that head are the sole remaining blocker after an otherwise clean review and confirmed human checkpoints. Exclude jobs that never started due to confirmed billing. Do not set it for missing or uncertain evidence, unresolved findings, a veto, or multiple targets.'
		if (delivery.mergedPublicationRecovery) {
			prompt +=
				' This PR already merged. Review the exact merged head against the current task acceptance criteria and record any missing approval or material finding. Do not amend, repair, or push the merged branch.'
		}
		prompt +=
			' Verify each PR’s actual base repository and branch. Check required reviews, branch protection and rulesets for that target, and any applicable task, project or company policy. Upstream contribution approval instructions apply to the upstream targets they cover. For a PR into a fork, verify whether the fork or project has adopted those instructions before treating them as required. Record the target and evidence for each human checkpoint, or report uncertainty when policy cannot be verified.'
		prompt +=
			' Pending/running CI and a bounded CLI watch timeout are not failed CI or technical uncertainty by themselves. Continue bounded status waits within the existing task deadline; do not finalize uncertain solely because one watch call timed out. Diagnose jobs that ran and failed and unconfirmed failures normally. Report any other missing, unverifiable or incomplete required verification honestly. Immediately before the final verdict, refresh each actual PR head, conversations/comments and review state; retain new related findings and invalidate affected evidence if inputs or findings changed.'
		const instructions = await tx
			.select({ content: conversationEvents.content })
			.from(conversationEvents)
			.where(
				and(
					eq(conversationEvents.task_id, task.id),
					eq(conversationEvents.organization_id, task.organization_id),
					eq(conversationEvents.role, 'user'),
					eq(conversationEvents.event_type, 'message'),
					delivery.deliverySessionIds.length
						? notInArray(conversationEvents.session_id, delivery.deliverySessionIds)
						: undefined,
				),
			)
			.orderBy(desc(conversationEvents.created_at))
			.limit(21)
		prompt += ` Accepted task description: ${task.ticket_description ?? ''}. Human task instructions, newest first: ${JSON.stringify(instructions.slice(0, 20))}. Later explicit human merge limits remain binding; worker-only restrictions describe your role, not the daemon's authority.`
		if (instructions.length > 20)
			prompt +=
				' Additional human task instructions exist: obtain the remaining history or report uncertainty; do not assume all policy checkpoints are satisfied.'
	}
	const labels: NonNullable<Session['labels']> = [
		{
			name: kind === 'pr' ? 'rpi:describe-pr' : kind === 'repair' ? 'rpi:implementation' : 'rpi:review',
			title: kind,
		},
	]
	if (useSolDiagnosis) labels.push({ name: DELIVERY_DIAGNOSIS_LABEL, title: 'Read-only blocker diagnosis' })

	await createSessionForLaunch(tx, {
		deliveryManaged: true,
		id,
		taskId: task.id,
		organizationId: task.organization_id,
		resourceOwnerUserId: task.resource_owner_user_id,
		createdBy: task.resource_owner_user_id,
		title: `delivery ${kind}: ${task.name}`,
		prompt,
		workingDirectory: source.working_directory,
		hostId: delivery.hostId,
		codingAgent: source.coding_agent ?? 'claude',
		provider: source.provider ?? 'anthropic',
		model: useSolDiagnosis ? DELIVERY_DIAGNOSIS_MODEL : (source.model ?? 'opus'),
		effort: useSolDiagnosis ? 'high' : (source.effort ?? undefined),
		permissionsMode: useSolDiagnosis ? 'default' : (source.permissions_mode ?? 'default'),
		labels,
	})
	delivery.managedSessionId = id
	delivery.managedAt = Date.now()
	delivery.deliverySessionIds.push(id)
}

function isCheckoutBlocker(message: string | null) {
	// Existing rows may append the outcome of the bounded Main recovery.
	return message === DELIVERY_CHECKOUT_BLOCKER || message?.startsWith(DELIVERY_CHECKOUT_BLOCKER + ' ')
}

export async function deliveryAttention(
	tx: Tx,
	task: Task,
	delivery: AutomaticDelivery,
	message: string,
	history: Session[],
) {
	if (delivery.phase !== 'attention') {
		delivery.attentionDiagnosis = undefined
		delivery.attentionDuringPublication =
			delivery.phase === 'pr' ||
			(delivery.phase === 'inspect' && delivery.mode !== 'archive-only' && delivery.heads.length === 0)
	}
	delivery.phase = 'attention'
	if (delivery.attention !== message) {
		const sameCheckoutBlocker =
			delivery.mergedPublicationRecovery && isCheckoutBlocker(delivery.attention) && isCheckoutBlocker(message)
		if (!sameCheckoutBlocker) delivery.blockerAlert = undefined
		delivery.attentionDiagnosis = undefined
	}
	delivery.attention = message
	delivery.lease = null
	const source = history.find((session) => session.id === delivery.sourceSessionId)
	if (
		delivery.recoveryAttempts === 0 &&
		source &&
		!source.archived &&
		history.every((session) => ['ready_for_input', 'failed', 'lost', 'interrupted'].includes(session.status))
	) {
		delivery.recoveryAttempts = 1
		const previous = history.find((session) => session.id === delivery.managedSessionId)
		await launchDeliverySession(tx, task, delivery, source, 'attention', previous)
	} else if (delivery.recoveryAttempts > 0)
		delivery.attention = `${message} Automatic Main recovery is exhausted; task-owner attention required.`
	await saveDelivery(tx, task, delivery)
}

async function queueDescribePR(tx: Tx, task: Task, delivery: AutomaticDelivery, source: Session) {
	delivery.phase = 'pr'
	try {
		await tx.transaction((savepoint) => launchDeliverySession(savepoint, task, delivery, source, 'pr'))
	} catch (error) {
		Sentry.captureException(error)
		delivery.phase = 'attention'
		delivery.attentionDuringPublication = true
		delivery.attention = 'Could not queue Describe PR. Check the task host and workspace.'
	}
	await saveDelivery(tx, task, delivery)
}

async function reserveDeliveryAction(
	tx: Tx,
	task: Task,
	delivery: AutomaticDelivery,
	kind: DeliveryAction['kind'],
	revision: string,
	heads = delivery.heads,
	canRecoverMergedPublication = false,
	githubCheckRetry?: DeliveryAction['githubCheckRetry'],
	manualMergeDecisionId?: string,
	postMergeReviewId?: string,
): Promise<DeliveryAction> {
	const now = Date.now()
	const lease = {
		id: uuidv7(),
		kind,
		expiresAt: now + DELIVERY_LEASE_MS,
		revision,
		canRecoverMergedPublication: canRecoverMergedPublication ? (true as const) : undefined,
		manualMergeDecisionId,
		postMergeReviewId,
		githubCheckRetry,
	}
	// Passive GitHub observations follow a polling interval, so they do not measure worker wait.
	if (kind !== 'observe') delivery.claimLatencyMs = Math.max(0, now - delivery.managedAt)
	// Also advances the persisted fairness timestamp when no managed session is live.
	delivery.managedAt = now
	delivery.lease = lease
	await saveDelivery(tx, task, delivery, { preserveActivity: kind === 'observe' })
	return {
		taskId: task.id,
		leaseId: lease.id,
		kind,
		targets: delivery.targets,
		heads,
		githubCheckRetry,
	}
}

function attentionObservationHeads(delivery: AutomaticDelivery) {
	return delivery.heads.length > 0 ? delivery.heads : (delivery.attentionObservation?.heads ?? [])
}

function attentionObservationRevision(delivery: AutomaticDelivery, workRevision: string) {
	return JSON.stringify([
		workRevision,
		delivery.hostId,
		delivery.mode,
		delivery.sourceSessionId,
		delivery.targets,
		attentionObservationHeads(delivery),
	])
}

function deliveryWorkHash(revision: string) {
	return createHash('sha256').update(revision).digest('hex')
}

async function optionalManualMergeReview(
	tx: Tx,
	task: Task,
	delivery: AutomaticDelivery,
	context: Awaited<ReturnType<typeof deliveryContext>>,
	heads: DeliveryHead[],
) {
	const source = context.history.find((session) => session.id === delivery.sourceSessionId)
	const review = delivery.reviews.at(-1)
	if (
		task.archived ||
		task.is_draft ||
		activeTaskAttention(task) ||
		delivery.authorizedBy !== task.resource_owner_user_id ||
		delivery.mode !== 'pr-only' ||
		delivery.phase !== 'attention' ||
		delivery.recoveryAttempts !== 1 ||
		delivery.managedSessionId ||
		!context.allIdle ||
		context.untracked ||
		context.revision !== delivery.workRevision ||
		!source ||
		source.archived ||
		source.status !== 'ready_for_input' ||
		source.host_id !== delivery.hostId ||
		source.created_by !== task.resource_owner_user_id ||
		source.resource_owner_user_id !== task.resource_owner_user_id ||
		context.history.some((session) => session.status === 'lost' || session.status === 'interrupted') ||
		review?.verdict !== 'blocked' ||
		!review.humanCheckpointsSatisfied ||
		!review.optionalTestGaps ||
		review.findings.length ||
		review.githubCheckBlockers ||
		delivery.targets.length !== heads.length ||
		!sameDeliveryHeads(review.heads, delivery.heads) ||
		!sameDeliveryHeads(review.heads, heads) ||
		heads.some((head) => !head.merged || head.draft !== false)
	)
		return null
	return (await hasPendingDeliveryApproval(tx, task, context.history)) ? null : review
}

async function hasPendingDeliveryApproval(tx: Tx, task: Task, history: Session[]) {
	const [pendingApproval] = await tx
		.select({ id: approvals.id })
		.from(approvals)
		.where(
			and(
				eq(approvals.organization_id, task.organization_id),
				inArray(
					approvals.session_id,
					history.map((session) => session.id),
				),
				eq(approvals.status, 'pending'),
			),
		)
		.limit(1)
	return pendingApproval !== undefined
}

async function readPostMergeEvidence(tx: Tx, task: Task, artifactId: string, heads: DeliveryHead[]) {
	const [artifact] = await tx
		.select({ content: artifacts.content })
		.from(artifacts)
		.where(
			and(
				eq(artifacts.id, artifactId),
				eq(artifacts.task_id, task.id),
				eq(artifacts.organization_id, task.organization_id),
				eq(artifacts.resource_owner_user_id, task.resource_owner_user_id),
				eq(artifacts.created_by, task.resource_owner_user_id),
				eq(artifacts.is_deleted, false),
				eq(artifacts.storage_type, 'postgres'),
			),
		)
		.for('share')
	if (!artifact || !heads.every((head) => artifact.content.includes(head.sha))) return null
	return createHash('sha256').update(artifact.content).digest('hex')
}

async function readReconciledCheckpointEvidence(
	tx: Tx,
	task: Task,
	delivery: AutomaticDelivery,
	heads: DeliveryHead[],
	artifactId: string,
) {
	const earlier = delivery.reviews.at(-1)
	if (
		delivery.mode !== 'pr-only' ||
		earlier?.humanCheckpointsSatisfied !== false ||
		!sameDeliveryHeads(earlier.heads, delivery.heads) ||
		sameDeliveryHeads(earlier.heads, heads)
	)
		return null
	return readPostMergeEvidence(tx, task, artifactId, [...earlier.heads, ...heads])
}

async function canFinishPostMergeReview(
	tx: Tx,
	task: Task,
	delivery: AutomaticDelivery,
	context: Awaited<ReturnType<typeof deliveryContext>>,
	checkpointWorkRevisionDigest?: string,
) {
	const source = context.history.find((session) => session.id === delivery.sourceSessionId)
	const earlier = delivery.reviews.at(-1)
	const workMatches = checkpointWorkRevisionDigest
		? deliveryWorkHash(context.revision) === checkpointWorkRevisionDigest
		: context.revision === delivery.workRevision
	return Boolean(
		!task.archived &&
		!task.is_draft &&
		delivery.phase === 'attention' &&
		delivery.authorizedBy === task.resource_owner_user_id &&
		delivery.recoveryAttempts === 1 &&
		!delivery.managedSessionId &&
		!delivery.manualMergeCompletion &&
		!delivery.manualMergeOffer &&
		context.allIdle &&
		!context.untracked &&
		workMatches &&
		source?.status === 'ready_for_input' &&
		!source.archived &&
		source.host_id === delivery.hostId &&
		source.created_by === task.resource_owner_user_id &&
		source.resource_owner_user_id === task.resource_owner_user_id &&
		earlier &&
		(earlier.humanCheckpointsSatisfied || checkpointWorkRevisionDigest) &&
		!earlier.optionalTestGaps &&
		!earlier.githubCheckBlockers &&
		(delivery.mode !== 'merge' || earlier.automaticMergeAllowed) &&
		!earlier.findings.some((finding) => !finding.related && ['P0', 'P1'].includes(finding.priority)) &&
		!context.history.some((session) => session.status === 'lost' || session.status === 'interrupted') &&
		!activeTaskAttention(task) &&
		!(await hasPendingDeliveryApproval(tx, task, context.history)),
	)
}

export async function requestPostMergeReview(
	tx: Tx,
	task: Task,
	input: z.infer<typeof PostMergeReviewInputSchema>,
): Promise<PostMergeReview | null> {
	const delivery = decodeDelivery(task.automatic_delivery)
	if (!delivery || delivery.authorizedBy !== task.resource_owner_user_id) return null
	const existing = delivery.postMergeReview
	if (existing?.requestId === input.requestId)
		return existing.artifactId === input.artifactId &&
			existing.checkpointEvidenceArtifactId === input.checkpointEvidenceArtifactId &&
			sameDeliveryHeads(existing.heads, input.heads)
			? existing
			: null
	if (existing?.status === 'verifying') return null

	const observed = delivery.attentionObservation?.heads
	const previous = delivery.reviews.at(-1)
	if (
		!observed ||
		!sameDeliveryHeads(observed, input.heads) ||
		observed.length !== delivery.targets.length ||
		!observed.every((head) => head.merged && head.draft === false) ||
		!delivery.targets.every((target) => observed.some((head) => sameTarget(head, target))) ||
		!delivery.heads.length ||
		!delivery.heads.every((tracked) =>
			observed.some((head) => sameTarget(head, tracked) && head.number === tracked.number),
		) ||
		!previous ||
		(sameDeliveryHeads(previous.heads, observed) && deliveryReviewVerdict(previous) !== 'clean')
	)
		return null
	const checkpointArtifactId = input.checkpointEvidenceArtifactId
	const checkpointEvidenceDigest = checkpointArtifactId
		? await readReconciledCheckpointEvidence(tx, task, delivery, observed, checkpointArtifactId)
		: null
	if (checkpointArtifactId && !checkpointEvidenceDigest) return null
	const context = await deliveryContext(tx, task, delivery)
	const checkpointWorkRevisionDigest = checkpointEvidenceDigest ? deliveryWorkHash(context.revision) : undefined
	if (!(await canFinishPostMergeReview(tx, task, delivery, context, checkpointWorkRevisionDigest))) return null
	const evidenceDigest = await readPostMergeEvidence(tx, task, input.artifactId, observed)
	if (!evidenceDigest) return null

	const review: PostMergeReview = {
		...input,
		heads: observed,
		authorizedBy: task.resource_owner_user_id,
		evidenceDigest,
		checkpointEvidenceDigest: checkpointEvidenceDigest ?? undefined,
		checkpointWorkRevisionDigest,
		requestedAt: Date.now(),
		status: 'verifying',
	}
	delivery.postMergeReview = review
	await saveDelivery(tx, task, delivery)
	return review
}

export async function requestManualMergeDecision(
	tx: Tx,
	task: Task,
	offerId: string,
	decisionId: string,
	choice: z.infer<typeof ManualMergeChoiceSchema>,
) {
	const delivery = decodeDelivery(task.automatic_delivery)
	if (!delivery || delivery.authorizedBy !== task.resource_owner_user_id) return null
	const previous = delivery.manualMergeCompletion
	if (previous?.id === decisionId) {
		return (
			previous.status === 'kept-open'
				? choice.action === 'keep-open'
				: choice.action === 'complete' && choice.rationale === previous.rationale
		)
			? previous
			: null
	}
	const offered = describeManualMergeOffer(delivery)
	if (!offered || offered.id !== offerId || !delivery.manualMergeOffer) return null
	const context = await deliveryContext(tx, task, delivery)
	const review = await optionalManualMergeReview(tx, task, delivery, context, offered.heads)
	if (!review || deliveryWorkHash(context.revision) !== delivery.manualMergeOffer.workHash) return null
	if (previous?.status === 'verifying') return null
	const fields = {
		id: decisionId,
		reviewSessionId: review.sessionId,
		ownerId: task.resource_owner_user_id,
		decidedAt: Date.now(),
		heads: offered.heads,
		gaps: offered.gaps,
	}
	delivery.manualMergeCompletion =
		choice.action === 'complete'
			? { ...fields, status: 'verifying', rationale: choice.rationale }
			: { ...fields, status: 'kept-open' }
	await saveDelivery(tx, task, delivery)
	return delivery.manualMergeCompletion
}

export async function canNotifyManualMergeDecision(tx: Tx, task: Task, delivery: AutomaticDelivery) {
	const offer = describeManualMergeOffer(delivery)
	if (!offer || delivery.manualMergeCompletion?.reviewSessionId === delivery.manualMergeOffer?.reviewSessionId)
		return false
	const context = await deliveryContext(tx, task, delivery)
	return Boolean(
		(await optionalManualMergeReview(tx, task, delivery, context, offer.heads)) &&
		deliveryWorkHash(context.revision) === delivery.manualMergeOffer?.workHash,
	)
}

function mergedPublicationInvalidation(task: Task, delivery: AutomaticDelivery, history: Session[], source?: Session) {
	if (
		task.is_draft ||
		delivery.mode === 'archive-only' ||
		(delivery.mode === 'merge' && !delivery.reviews.length) ||
		source?.status !== 'ready_for_input' ||
		source.archived ||
		source.host_id !== delivery.hostId ||
		source.created_by !== delivery.authorizedBy ||
		source.resource_owner_user_id !== task.resource_owner_user_id
	)
		return 'The implementation source or its authorization changed after observing the merge.'
	if (history.some((session) => session.status === 'lost' || session.status === 'interrupted'))
		return 'The task has an interrupted session or a writer whose state is unknown.'
	return null
}

/** Reuse strict checkout inspection and the remaining QA budget for a newer, already merged PR.
 * A human checkpoint, an unresolved owner request or a same-head finding is never a retry signal. */
async function canReviewSupersedingMerge(
	tx: Tx,
	task: Task,
	delivery: AutomaticDelivery,
	context: Awaited<ReturnType<typeof deliveryContext>>,
	heads: DeliveryHead[],
) {
	const review = delivery.reviews.at(-1)
	return Boolean(
		delivery.mode !== 'archive-only' &&
		!delivery.mergedPublicationRecovery &&
		!delivery.observedHandoffRecovery &&
		!delivery.recoveredCommits &&
		!delivery.postMergeReview &&
		delivery.passes < 3 &&
		delivery.reviews.length === delivery.passes &&
		review &&
		review.sessionId !== delivery.sourceSessionId &&
		sameDeliveryHeads(review.heads, delivery.heads) &&
		!sameDeliveryHeads(review.heads, heads) &&
		heads.length === 1 &&
		heads[0]?.merged &&
		heads[0].draft === false &&
		!review.heads[0]?.merged &&
		(await canFinishPostMergeReview(tx, task, delivery, context)),
	)
}

function canRecoverMergedPublication(
	task: Task,
	delivery: AutomaticDelivery,
	history: Session[],
	source: Session,
	heads: DeliveryHead[],
) {
	return (
		delivery.attentionDuringPublication === true &&
		isCheckoutBlocker(delivery.attention) &&
		!delivery.mergedPublicationRecovery &&
		delivery.passes === 0 &&
		delivery.reviews.length === 0 &&
		delivery.heads.length === 0 &&
		heads.every((head) => head.merged && head.draft === false) &&
		(!delivery.recoveredCommits ||
			delivery.recoveredCommits.every((commit) =>
				heads.some((head) => sameTarget(commit, head) && commit.sha === head.sha),
			)) &&
		!activeTaskAttention(task) &&
		!mergedPublicationInvalidation(task, delivery, history, source)
	)
}

// Only resume a missing handoff, never reinterpret a recorded verdict or reopen a repair.
async function canRecoverHandoff(
	tx: Tx,
	task: Task,
	delivery: AutomaticDelivery,
	context: Awaited<ReturnType<typeof deliveryContext>>,
	heads: DeliveryHead[],
) {
	const publication = delivery.attentionDuringPublication === true
	const reason = publication ? DESCRIBE_STOPPED : CONTINUATION_STOPPED
	if (
		delivery.mode === 'archive-only' ||
		delivery.observedHandoffRecovery ||
		delivery.mergedPublicationRecovery ||
		!delivery.attention?.startsWith(reason) ||
		delivery.reviews.length !== 0 ||
		delivery.passes !== (publication ? 0 : 1) ||
		(publication ? delivery.heads.length !== 0 : !sameDeliveryHeads(delivery.heads, heads)) ||
		heads.some((head) => head.draft !== false) ||
		(delivery.recoveredCommits &&
			!delivery.recoveredCommits.every((commit) =>
				heads.some((head) => sameTarget(commit, head) && commit.sha === head.sha),
			))
	)
		return false
	// The diagnostic session follows the stopped worker. Its completion alone proves nothing.
	const worker = context.history.find((session) => session.id === delivery.deliverySessionIds.at(-2))
	return Boolean(
		worker &&
		!worker.archived &&
		worker.host_id === delivery.hostId &&
		worker.created_by === delivery.authorizedBy &&
		worker.resource_owner_user_id === task.resource_owner_user_id &&
		worker.labels?.some((label) =>
			publication ? label.name === 'rpi:describe-pr' : label.name === 'rpi:review' && label.title === 'review',
		) &&
		(await handoffStillAuthorized(tx, task, delivery, context)),
	)
}

export async function handoffStillAuthorized(
	tx: Tx,
	task: Task,
	delivery: AutomaticDelivery,
	context: Awaited<ReturnType<typeof deliveryContext>>,
) {
	const source = context.history.find((session) => session.id === delivery.sourceSessionId)
	return (
		!task.is_draft &&
		!task.archived &&
		!activeTaskAttention(task) &&
		delivery.authorizedBy === task.resource_owner_user_id &&
		source?.status === 'ready_for_input' &&
		!source.archived &&
		source.host_id === delivery.hostId &&
		source.created_by === delivery.authorizedBy &&
		source.resource_owner_user_id === task.resource_owner_user_id &&
		context.revision === delivery.workRevision &&
		!context.untracked &&
		!context.history.some((session) => session.status === 'lost' || session.status === 'interrupted') &&
		!(await hasPendingDeliveryApproval(tx, task, context.history))
	)
}

function githubCheckBlocker(delivery: AutomaticDelivery) {
	if (delivery.mode !== 'merge' || delivery.targets.length !== 1 || delivery.heads.length !== 1) return
	const review = delivery.githubCheckRetryStarted
		? delivery.reviews.findLast((candidate) => candidate.verdict === 'blocked' && candidate.githubCheckBlockers)
		: delivery.reviews.at(-1)
	if (
		review?.verdict !== 'blocked' ||
		!review.automaticMergeAllowed ||
		!review.humanCheckpointsSatisfied ||
		review.findings.length !== 0 ||
		!sameDeliveryHeads(review.heads, delivery.heads)
	)
		return
	return review.githubCheckBlockers
}

function canResumeGithubChecks(
	task: Task,
	delivery: AutomaticDelivery,
	context: Awaited<ReturnType<typeof deliveryContext>>,
	source: Session,
) {
	return (
		!delivery.githubCheckRetryStarted &&
		delivery.passes < 3 &&
		!activeTaskAttention(task) &&
		source.status === 'ready_for_input' &&
		source.host_id === delivery.hostId &&
		context.revision === delivery.workRevision &&
		context.history.every((session) => session.status === 'ready_for_input')
	)
}

/** Called only by the existing authenticated host heartbeat continuation. One atomic action reservation. */
export async function claimTaskDelivery(
	tx: Tx,
	task: Task,
	supportsObservation = false,
	supportsMergedPublicationRecovery = false,
	supportsGithubCheckRetry = false,
): Promise<DeliveryAction | null> {
	const delivery = decodeDelivery(task.automatic_delivery)
	if (
		!delivery ||
		task.archived ||
		delivery.authorizedBy !== task.resource_owner_user_id ||
		delivery.phase === 'disabled' ||
		delivery.phase === 'archived'
	)
		return null
	const context = await deliveryContext(tx, task, delivery)
	const source = context.history.find((session) => session.id === delivery.sourceSessionId)
	if (delivery.observedHandoffRecovery && delivery.phase !== 'attention') {
		if (!supportsMergedPublicationRecovery || activeTaskAttention(task)) return null
		if (context.allIdle && !(await handoffStillAuthorized(tx, task, delivery, context))) {
			await deliveryAttention(
				tx,
				task,
				delivery,
				'Work or authorization changed after observing the published PR. Check the task before resuming.',
				context.history,
			)
			return null
		}
	}
	if (delivery.mergedPublicationRecovery && delivery.phase !== 'attention') {
		if (!supportsMergedPublicationRecovery || activeTaskAttention(task)) return null
		const invalidated = mergedPublicationInvalidation(task, delivery, context.history, source)
		if (invalidated) {
			if (context.allIdle) await deliveryAttention(tx, task, delivery, invalidated, context.history)
			return null
		}
	}
	if (
		source &&
		(source.created_by !== delivery.authorizedBy || source.resource_owner_user_id !== task.resource_owner_user_id)
	)
		return null
	if (!source || source.archived) {
		if (delivery.phase !== 'attention')
			await deliveryAttention(
				tx,
				task,
				delivery,
				'Implementation source session is unavailable. Check the task before resuming.',
				context.history,
			)
		return null
	}
	if (
		delivery.githubCheckRetryStarted &&
		delivery.phase !== 'attention' &&
		(!supportsGithubCheckRetry || activeTaskAttention(task))
	)
		return null
	// A completed turn can report a failed validation or ask for input.
	// Hold publication until this same session supplies the stock handoff.
	if (delivery.phase === 'attention' && delivery.attention === AWAITING_IMPLEMENTATION_HANDOFF) {
		if (!context.allIdle || source.status !== 'ready_for_input' || activeTaskAttention(task)) return null
		if (!hasImplementationHandoff(await latestDeliveryMessage(tx, task.organization_id, source.id))) return null
		delivery.phase = 'implementation'
		delivery.attention = null
		delivery.blockerAlert = undefined
	}
	const recoverCommit =
		delivery.mode !== 'archive-only' &&
		(source.status === 'failed' || (delivery.outlineHandoffEventId && source.status === 'ready_for_input'))
	if (
		delivery.phase === 'implementation' &&
		!recoverCommit &&
		['failed', 'lost', 'interrupted', 'needs_approval'].includes(source.status)
	) {
		await deliveryAttention(
			tx,
			task,
			delivery,
			'Implementation failed or requires a human checkpoint.',
			context.history,
		)
		return null
	}
	if (delivery.phase === 'attention') {
		if (delivery.recoveryAttempts === 0 && context.allIdle) {
			await deliveryAttention(
				tx,
				task,
				delivery,
				delivery.attention ?? 'Delivery requires attention.',
				context.history,
			)
			return null
		}
		const recovery = context.history.find((session) => session.id === delivery.managedSessionId)
		if (
			recovery &&
			(recovery.status === 'ready_for_input' ||
				['failed', 'lost', 'interrupted'].includes(recovery.status) ||
				Date.now() - delivery.managedAt > 30 * 60_000)
		) {
			delivery.attention = `${delivery.attention} Main recovery ended without automatic resolution (${recovery.status}); task-owner attention required. No further automatic recovery will run.`
			delivery.managedSessionId = null
			await saveDelivery(tx, task, delivery)
			return null
		}
		const now = Date.now()
		const decision = delivery.manualMergeCompletion
		const pendingDecision = decision?.status === 'verifying' ? decision : undefined
		const postMergeReview = delivery.postMergeReview
		const pendingReview = postMergeReview?.status === 'verifying' ? postMergeReview : undefined
		if (
			pendingReview &&
			(now - pendingReview.requestedAt > 3 * DELIVERY_LEASE_MS ||
				!(await canFinishPostMergeReview(
					tx,
					task,
					delivery,
					context,
					pendingReview.checkpointWorkRevisionDigest,
				)))
		) {
			pendingReview.status = 'rejected'
			await saveDelivery(tx, task, delivery)
			return null
		}
		if (
			pendingDecision &&
			(!(await optionalManualMergeReview(tx, task, delivery, context, pendingDecision.heads)) ||
				!describeManualMergeOffer(delivery) ||
				now - pendingDecision.decidedAt > 3 * DELIVERY_LEASE_MS)
		) {
			delivery.manualMergeCompletion = { ...pendingDecision, status: 'failed' }
			await saveDelivery(tx, task, delivery)
			return null
		}
		if (
			!supportsObservation ||
			delivery.recoveryAttempts !== 1 ||
			delivery.managedSessionId ||
			!context.allIdle ||
			context.untracked ||
			(delivery.lease && delivery.lease.expiresAt > now) ||
			(!pendingDecision &&
				(!pendingReview || delivery.managedAt > pendingReview.requestedAt) &&
				now - delivery.managedAt < ATTENTION_OBSERVATION_INTERVAL_MS)
		)
			return null
		return reserveDeliveryAction(
			tx,
			task,
			delivery,
			'observe',
			attentionObservationRevision(delivery, context.revision),
			attentionObservationHeads(delivery),
			supportsMergedPublicationRecovery,
			supportsGithubCheckRetry && canResumeGithubChecks(task, delivery, context, source)
				? githubCheckBlocker(delivery)
				: undefined,
			pendingDecision?.id,
			pendingReview?.requestId,
		)
	}
	if (delivery.lease) {
		if (delivery.lease.expiresAt > Date.now()) return null
		// Never repeat an uncertain irreversible action after a lost response or process death.
		if (delivery.lease.kind === 'merge') {
			await deliveryAttention(
				tx,
				task,
				delivery,
				'Merge execution outcome is unknown after lease expiry; inspect GitHub before recovery.',
				context.history,
			)
			return null
		}
		delivery.lease = null
	}
	if (delivery.phase === 'pr' && !delivery.managedSessionId) {
		await deliveryAttention(tx, task, delivery, 'The Describe PR session is missing.', context.history)
		return null
	}
	if (delivery.managedSessionId) {
		const managed = context.history.find((session) => session.id === delivery.managedSessionId)
		// A host shutdown can mark the reviewer failed after the API accepted its exact-head report.
		const checkpointedReview = managed?.status === 'failed' && delivery.reviews.at(-1)?.sessionId === managed.id
		// An idle host may first poll after the deadline even though publication finished on time.
		const deadline = delivery.managedAt + 30 * 60_000
		const publishedInTime =
			delivery.phase === 'pr' && managed?.status === 'ready_for_input' && Number(managed.updated_at) <= deadline
		if (
			!managed ||
			managed.archived ||
			(!checkpointedReview &&
				(['failed', 'lost', 'interrupted'].includes(managed.status) ||
					(Date.now() > deadline && !publishedInTime)))
		) {
			await deliveryAttention(
				tx,
				task,
				delivery,
				delivery.phase === 'pr' ? DESCRIBE_STOPPED : CONTINUATION_STOPPED,
				context.history,
			)
			return null
		}
		if (delivery.phase === 'pr') {
			const hold =
				managed.status === 'needs_approval'
					? 'Describe PR needs approval. Open the session to review the request.'
					: managed.status === 'waiting_for_usage_limit'
						? 'Describe PR reached its usage limit. Check the session before resuming.'
						: null
			if (hold !== delivery.attention) {
				delivery.attention = hold
				delivery.blockerAlert = undefined
				await saveDelivery(tx, task, delivery)
			}
			if (hold) return null
		}
		if (managed.status !== 'ready_for_input' && !checkpointedReview) return null
		if (delivery.phase === 'repair' && managed.title?.startsWith('delivery review:')) {
			if (!context.allIdle) return null
			await launchDeliverySession(tx, task, delivery, source, 'repair')
			await saveDelivery(tx, task, delivery)
			return null
		}
		if (delivery.phase === 'review') {
			await deliveryAttention(
				tx,
				task,
				delivery,
				'Independent review finished without valid exact-head evidence.',
				context.history,
			)
			return null
		}
		delivery.managedSessionId = null
		delivery.phase = 'inspect'
	}
	if (!context.allIdle) return null
	if (context.untracked) {
		await deliveryAttention(
			tx,
			task,
			delivery,
			'Task has an untracked branch, repository, or host. All relevant work must be explicitly covered.',
			context.history,
		)
		return null
	}
	if (delivery.phase === 'implementation') {
		if (activeTaskAttention(task)) return null
		if (
			recoverCommit &&
			(context.history.some((session) => session.status === 'lost') || source.host_id !== delivery.hostId)
		) {
			await deliveryAttention(
				tx,
				task,
				delivery,
				'Cannot recover implementation with an unknown writer or different source host.',
				context.history,
			)
			return null
		}
		if (!recoverCommit && source.status !== 'ready_for_input') return null
		if (delivery.outlineHandoffEventId) {
			if (activeTaskAttention(task)) return null
			const latest = await latestDeliveryMessage(tx, task.organization_id, source.id)
			if (latest?.id !== delivery.outlineHandoffEventId) {
				await deliveryAttention(
					tx,
					task,
					delivery,
					'The outline handoff changed before publication. Check the latest task turn.',
					context.history,
				)
				return null
			}
		}
		if (!recoverCommit && delivery.mode !== 'archive-only' && !delivery.outlineHandoffEventId) {
			const latest = await latestDeliveryMessage(tx, task.organization_id, source.id)
			if (!hasImplementationHandoff(latest)) {
				delivery.phase = 'attention'
				delivery.attention = AWAITING_IMPLEMENTATION_HANDOFF
				delivery.attentionDuringPublication = false
				await saveDelivery(tx, task, delivery)
				return null
			}
		}
		delivery.workRevision = context.revision
		if (!recoverCommit && delivery.mode !== 'archive-only') {
			await queueDescribePR(tx, task, delivery, source)
			return null
		}
		if (!recoverCommit) delivery.phase = 'inspect'
	}
	if (context.revision !== delivery.workRevision) {
		await deliveryAttention(
			tx,
			task,
			delivery,
			'Newer work or session activity invalidated delivery evidence.',
			context.history,
		)
		return null
	}
	let kind: DeliveryAction['kind'] = 'inspect'
	if (delivery.phase === 'implementation') kind = 'recover'
	else if (delivery.phase === 'merge' || delivery.phase === 'archive') kind = delivery.phase
	return reserveDeliveryAction(
		tx,
		task,
		delivery,
		kind,
		context.revision,
		delivery.heads,
		false,
		kind === 'merge' && delivery.githubCheckRetryStarted ? githubCheckBlocker(delivery) : undefined,
	)
}

export async function acceptDeliveryReview(tx: Tx, task: Task, review: DeliveryReview) {
	const delivery = decodeDelivery(task.automatic_delivery)
	if (
		!delivery ||
		delivery.phase !== 'review' ||
		(delivery.mergedPublicationRecovery &&
			(task.archived || delivery.authorizedBy !== task.resource_owner_user_id || activeTaskAttention(task))) ||
		delivery.managedSessionId !== review.sessionId ||
		review.sessionId === delivery.sourceSessionId ||
		!sameDeliveryHeads(delivery.heads, review.heads)
	)
		return false
	const context = await deliveryContext(tx, task, delivery)
	if (
		context.revision !== delivery.workRevision ||
		(delivery.observedHandoffRecovery && !(await handoffStillAuthorized(tx, task, delivery, context))) ||
		(delivery.mergedPublicationRecovery &&
			(context.untracked ||
				mergedPublicationInvalidation(
					task,
					delivery,
					context.history,
					context.history.find((session) => session.id === delivery.sourceSessionId),
				)))
	)
		return false
	if (!context.history.some((session) => session.id === review.sessionId && session.status === 'running'))
		return false
	delivery.reviews.push(review)
	const verdict = deliveryReviewVerdict(review)
	if (verdict === 'repair' && delivery.heads.some((head) => head.merged)) {
		await deliveryAttention(
			tx,
			task,
			delivery,
			'Reviewed work is already merged. Record findings in a follow-up; do not repair the merged PR branch.',
			context.history,
		)
		return true
	}
	if (delivery.mode === 'merge' && !review.automaticMergeAllowed) {
		await deliveryAttention(
			tx,
			task,
			delivery,
			'Independent review found a policy veto on automatic merge.',
			context.history,
		)
		return true
	}
	if (delivery.githubCheckRetryStarted && verdict === 'repair') {
		await deliveryAttention(
			tx,
			task,
			delivery,
			'Independent review found issues after the GitHub check retry. Repair changes the reviewed head and needs owner attention.',
			context.history,
		)
		return true
	}
	if (verdict === 'attention' || (verdict === 'repair' && delivery.passes >= 3)) {
		await deliveryAttention(
			tx,
			task,
			delivery,
			verdict === 'attention'
				? 'Review is uncertain or blocked.'
				: 'Three review passes exhausted with findings requiring repair.',
			context.history,
		)
		return true
	}
	// The review session must stop before the heartbeat can launch repair or reserve a worker action.
	delivery.phase = verdict === 'repair' ? 'repair' : 'inspect'
	await saveDelivery(tx, task, delivery)
	return true
}

function sameTarget(left: DeliveryTarget, right: DeliveryTarget) {
	return (
		left.repository.toLowerCase() === right.repository.toLowerCase() &&
		left.branch === right.branch &&
		left.base === right.base &&
		left.directory === right.directory
	)
}

export async function completeTaskDelivery(
	tx: Tx,
	task: Task,
	leaseId: string,
	heads: DeliveryHead[],
	error: string | null,
	recoveredCommits?: DeliveryCommit[],
) {
	const delivery = decodeDelivery(task.automatic_delivery)
	if (!delivery?.lease || delivery.authorizedBy !== task.resource_owner_user_id || delivery.lease.id !== leaseId)
		return false
	const lease = delivery.lease
	// The owning host can re-claim an expired read-only lease. A late reply cannot
	// turn a recoverable restart into a terminal blocker.
	if (
		(lease.kind === 'recover' || lease.kind === 'inspect' || lease.kind === 'observe') &&
		lease.expiresAt <= Date.now()
	)
		return false
	const context = await deliveryContext(tx, task, delivery)
	const source = context.history.find((session) => session.id === delivery.sourceSessionId)
	if (lease.kind === 'observe') {
		if (
			task.archived ||
			task.is_draft ||
			delivery.phase !== 'attention' ||
			delivery.recoveryAttempts !== 1 ||
			delivery.managedSessionId ||
			!source ||
			source.archived ||
			source.created_by !== delivery.authorizedBy ||
			source.resource_owner_user_id !== task.resource_owner_user_id ||
			!context.allIdle ||
			context.untracked ||
			lease.revision !== attentionObservationRevision(delivery, context.revision)
		)
			return false
		const trackedHeads = attentionObservationHeads(delivery)
		const matchesTargets =
			heads.length === delivery.targets.length &&
			delivery.targets.every((target) =>
				heads.some((head) => sameTarget(target, head) && head.draft !== undefined),
			)
		const matchesPRs = trackedHeads.every((previous) =>
			heads.some((head) => sameTarget(previous, head) && previous.number === head.number),
		)
		delivery.lease = null
		// A failed refresh keeps the last confirmed evidence and its original timestamp.
		const confirmed = !error && matchesTargets && matchesPRs
		const previous = delivery.attentionObservation
		const changed =
			confirmed &&
			(!previous ||
				!sameDeliveryHeads(previous.heads, heads) ||
				heads.some((head) =>
					previous.heads.some(
						(old) => sameTarget(old, head) && (old.merged !== head.merged || old.draft !== head.draft),
					),
				))
		const postMergeReview = delivery.postMergeReview
		if (postMergeReview?.status === 'verifying' && lease.postMergeReviewId === postMergeReview.requestId) {
			const checkpointArtifactId = postMergeReview.checkpointEvidenceArtifactId
			const checkpointReconciled = Boolean(
				checkpointArtifactId &&
				postMergeReview.checkpointEvidenceDigest &&
				postMergeReview.checkpointWorkRevisionDigest &&
				(await readReconciledCheckpointEvidence(
					tx,
					task,
					delivery,
					postMergeReview.heads,
					checkpointArtifactId,
				)) === postMergeReview.checkpointEvidenceDigest,
			)
			const eligible =
				postMergeReview.authorizedBy === task.resource_owner_user_id &&
				Date.now() - postMergeReview.requestedAt <= 3 * DELIVERY_LEASE_MS &&
				(!checkpointArtifactId || checkpointReconciled) &&
				(await canFinishPostMergeReview(
					tx,
					task,
					delivery,
					context,
					postMergeReview.checkpointWorkRevisionDigest,
				)) &&
				(await readPostMergeEvidence(tx, task, postMergeReview.artifactId, postMergeReview.heads)) ===
					postMergeReview.evidenceDigest
			if (
				eligible &&
				confirmed &&
				sameDeliveryHeads(postMergeReview.heads, heads) &&
				heads.every((head) => head.merged && head.draft === false)
			) {
				postMergeReview.status = 'completed'
				postMergeReview.verifiedAt = Date.now()
				delivery.heads = heads
				delivery.attention = null
				delivery.phase = 'archived'
				await archiveTaskRows(tx, task.id, task.organization_id, true, true)
			} else if (!eligible || !error) {
				postMergeReview.status = 'rejected'
			}
			await saveDelivery(tx, task, delivery, { preserveActivity: postMergeReview.status === 'verifying' })
			return true
		}
		const reviewed = delivery.reviews.at(-1)
		if (
			confirmed &&
			reviewed &&
			reviewed.sessionId !== source.id &&
			deliveryReviewVerdict(reviewed) === 'clean' &&
			(delivery.mode !== 'merge' || reviewed.automaticMergeAllowed) &&
			!reviewed.optionalTestGaps &&
			!reviewed.githubCheckBlockers &&
			sameDeliveryHeads(delivery.heads, heads) &&
			sameDeliveryHeads(reviewed.heads, heads) &&
			heads.every((head) => head.merged && head.draft === false) &&
			context.revision === delivery.workRevision &&
			source.status === 'ready_for_input' &&
			source.host_id === delivery.hostId &&
			!context.history.some((session) => session.status === 'lost' || session.status === 'interrupted') &&
			!delivery.manualMergeCompletion &&
			!activeTaskAttention(task) &&
			!(await hasPendingDeliveryApproval(tx, task, context.history))
		) {
			// A fresh GitHub read proved the independently reviewed heads were already merged.
			delivery.heads = heads
			delivery.attention = null
			delivery.phase = 'archived'
			await archiveTaskRows(tx, task.id, task.organization_id, true, true)
			await saveDelivery(tx, task, delivery)
			return true
		}
		const recoverPublication =
			confirmed &&
			lease.canRecoverMergedPublication === true &&
			(canRecoverMergedPublication(task, delivery, context.history, source, heads) ||
				(await canReviewSupersedingMerge(tx, task, delivery, context, heads)))
		const recoverHandoff =
			confirmed &&
			lease.canRecoverMergedPublication === true &&
			(await canRecoverHandoff(tx, task, delivery, context, heads))
		let completionChanged = false
		const review = confirmed ? await optionalManualMergeReview(tx, task, delivery, context, heads) : null
		if (confirmed) {
			const checkedAt = Date.now()
			delivery.attentionObservation = { checkedAt, heads, changedAt: changed ? checkedAt : previous?.changedAt }
			const workHash = deliveryWorkHash(context.revision)
			if (
				review &&
				(delivery.manualMergeOffer?.reviewSessionId !== review.sessionId ||
					delivery.manualMergeOffer.workHash !== workHash)
			) {
				delivery.manualMergeOffer = { id: uuidv7(), reviewSessionId: review.sessionId, workHash }
				completionChanged = true
			}
		}
		const decision = delivery.manualMergeCompletion
		if (decision?.status === 'verifying' && lease.manualMergeDecisionId === decision.id) {
			if (review?.sessionId === decision.reviewSessionId && sameDeliveryHeads(decision.heads, heads)) {
				delivery.manualMergeCompletion = { ...decision, status: 'completed', verifiedAt: Date.now() }
				delivery.phase = 'archived'
				await archiveTaskRows(tx, task.id, task.organization_id, true, true)
				await saveDelivery(tx, task, delivery)
				return true
			}
			delivery.manualMergeCompletion = { ...decision, status: 'failed' }
			completionChanged = true
		}
		const recoverChecks =
			confirmed &&
			lease.githubCheckRetry !== undefined &&
			canResumeGithubChecks(task, delivery, context, source) &&
			githubCheckBlocker(delivery) !== undefined &&
			sameDeliveryHeads(heads, delivery.heads) &&
			heads.every((head) => head.draft === false && head.githubChecksPassed)
		if (recoverChecks) {
			delivery.githubCheckRetryStarted = true
			delivery.phase = 'inspect'
			delivery.attention = null
		}
		if (recoverHandoff) {
			// Pin the observation for strict checkout verification. Never republish or reset budgets.
			delivery.observedHandoffRecovery = true
			delivery.heads = heads
			delivery.phase = 'inspect'
			delivery.attention = null
		}
		if (recoverPublication) {
			// Reverify the GitHub observation with the ordinary strict checkout inspection first.
			// This records a single attempt and authorizes no new merge, repair, or retry budget.
			delivery.mergedPublicationRecovery = true
			delivery.heads = heads
			delivery.workRevision = context.revision
			delivery.phase = 'inspect'
		}
		await saveDelivery(tx, task, delivery, {
			preserveActivity:
				!changed && !recoverPublication && !recoverHandoff && !recoverChecks && !completionChanged,
		})
		return true
	}
	if (delivery.githubCheckRetryStarted && activeTaskAttention(task)) return false
	if (delivery.observedHandoffRecovery && !(await handoffStillAuthorized(tx, task, delivery, context))) return false
	if (
		delivery.mergedPublicationRecovery &&
		(activeTaskAttention(task) || mergedPublicationInvalidation(task, delivery, context.history, source))
	)
		return false
	if (
		error ||
		lease.expiresAt < Date.now() ||
		!context.allIdle ||
		context.untracked ||
		context.revision !== lease.revision ||
		task.archived
	) {
		await deliveryAttention(
			tx,
			task,
			delivery,
			error ?? 'Work changed or verification expired during delivery.',
			context.history,
		)
		return true
	}
	delivery.lease = null
	if (!source) return false
	if (lease.kind === 'recover') {
		if (delivery.outlineHandoffEventId && activeTaskAttention(task)) return false
		if (
			(source.status !== 'failed' && !(delivery.outlineHandoffEventId && source.status === 'ready_for_input')) ||
			!recoveredCommits ||
			recoveredCommits.length !== delivery.targets.length ||
			!delivery.targets.every((target) => recoveredCommits.some((commit) => sameTarget(target, commit)))
		) {
			await deliveryAttention(
				tx,
				task,
				delivery,
				'Recovery did not verify committed work for every authorized target.',
				context.history,
			)
			return true
		}
		delivery.recoveredCommits = recoveredCommits
		await queueDescribePR(tx, task, delivery, source)
		return true
	}
	const matchesTargets =
		heads.length === delivery.targets.length &&
		delivery.targets.every((target) => heads.some((head) => sameTarget(target, head)))
	if (!matchesTargets) {
		await deliveryAttention(
			tx,
			task,
			delivery,
			'Fresh GitHub verification did not cover every authorized target.',
			context.history,
		)
		return true
	}
	if (
		delivery.recoveredCommits &&
		delivery.heads.length === 0 &&
		!delivery.recoveredCommits.every((commit) =>
			heads.some((head) => sameTarget(commit, head) && commit.sha === head.sha),
		)
	) {
		await deliveryAttention(
			tx,
			task,
			delivery,
			'The published PR heads differ from the recovered implementation commits.',
			context.history,
		)
		return true
	}
	if (
		delivery.recoveredCommits &&
		delivery.heads.some(
			(previous) => !heads.some((head) => sameTarget(previous, head) && previous.number === head.number),
		)
	) {
		await deliveryAttention(
			tx,
			task,
			delivery,
			'The recovered implementation PR identity changed.',
			context.history,
		)
		return true
	}
	if (
		delivery.mergedPublicationRecovery &&
		(!heads.every((head) => head.merged && head.draft !== true) || !sameDeliveryHeads(delivery.heads, heads))
	) {
		await deliveryAttention(
			tx,
			task,
			delivery,
			'The observed merged PR changed before strict verification. Check the exact hosted PR and checkout.',
			context.history,
		)
		return true
	}
	if (
		delivery.observedHandoffRecovery &&
		delivery.reviews.length === 0 &&
		(!sameDeliveryHeads(delivery.heads, heads) || heads.some((head) => head.draft !== false))
	) {
		await deliveryAttention(
			tx,
			task,
			delivery,
			'The published PR changed before strict verification. Check the exact hosted PR and checkout.',
			context.history,
		)
		return true
	}
	if (delivery.githubCheckRetryStarted && !sameDeliveryHeads(delivery.heads, heads)) {
		await deliveryAttention(
			tx,
			task,
			delivery,
			'PR changed after retrying the GitHub checks. Review the new head before continuing.',
			context.history,
		)
		return true
	}
	if (lease.kind === 'archive') {
		const review = delivery.reviews.at(-1)
		if (
			!heads.every((head) => head.merged) ||
			!review ||
			deliveryReviewVerdict(review) !== 'clean' ||
			!sameDeliveryHeads(review.heads, heads)
		) {
			await deliveryAttention(
				tx,
				task,
				delivery,
				'Archive rejected: not all PRs are merged at independently reviewed exact heads.',
				context.history,
			)
			return true
		}
		delivery.phase = 'archived'
		await archiveTaskRows(tx, task.id, task.organization_id, true, true)
		await saveDelivery(tx, task, delivery)
		return true
	}
	const review = delivery.reviews.at(-1)
	delivery.heads = heads
	if (review && sameDeliveryHeads(review.heads, heads) && deliveryReviewVerdict(review) === 'clean') {
		if (heads.every((head) => head.merged)) delivery.phase = 'archive'
		else if (delivery.mode === 'merge') delivery.phase = 'merge'
		else {
			delivery.phase = 'inspect'
			if (delivery.mode === 'pr-only' && delivery.manualMergeNotice?.reviewSessionId !== review.sessionId) {
				delivery.manualMergeNotice = { reviewSessionId: review.sessionId, readyAt: Date.now() }
			}
		}
	} else {
		delivery.manualMergeNotice = undefined
		if (delivery.mode === 'archive-only' && heads.some((head) => !head.merged)) {
			await deliveryAttention(
				tx,
				task,
				delivery,
				'Archive-only authorization cannot merge an open PR.',
				context.history,
			)
			return true
		}
		if (delivery.passes >= 3) {
			await deliveryAttention(
				tx,
				task,
				delivery,
				'Changed heads or findings exhausted the three-pass review budget.',
				context.history,
			)
			return true
		}
		delivery.passes += 1
		delivery.phase = 'review'
		await launchDeliverySession(tx, task, delivery, source, 'review')
	}
	await saveDelivery(tx, task, delivery)
	return true
}
