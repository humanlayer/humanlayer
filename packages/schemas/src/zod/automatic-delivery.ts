import z from 'zod/v4'

export const ProjectDeliveryModeSchema = z.enum(['off', 'pr-only', 'merge'])
export const TaskDeliveryOverrideSchema = z.enum(['inherit', 'off', 'local-only', 'pr-only', 'merge'])
export type TaskDeliveryOverride = z.infer<typeof TaskDeliveryOverrideSchema>

export const LOCAL_ONLY_INSTRUCTION =
	'Keep work in the checkout. Do not push branches or commits, open a pull request, or publish changes.'
export const TaskDeliverySnapshotSchema = z.object({
	mode: ProjectDeliveryModeSchema,
	localOnly: z.literal(true).optional(),
	authorizedBy: z.string(),
	authorizedAt: z.number(),
})
export type TaskDeliverySnapshot = z.infer<typeof TaskDeliverySnapshotSchema>

export function snapshotProjectDelivery(input: {
	projectOwner: string
	taskOwner: string
	projectMode: z.infer<typeof ProjectDeliveryModeSchema>
	override?: TaskDeliveryOverride
}): TaskDeliverySnapshot {
	const authorization = { authorizedBy: input.taskOwner, authorizedAt: Date.now() }
	if (input.override === 'local-only') return { mode: 'off', localOnly: true, ...authorization }
	const mode =
		input.override && input.override !== 'inherit'
			? input.override
			: input.projectOwner === input.taskOwner
				? input.projectMode
				: 'off'
	return { mode, ...authorization }
}

const GitHubRepositoryNameSchema = z.string().regex(/^[\w.-]+\/[\w.-]+$/)
const GITHUB_REPOSITORY_PREFIX = 'github.com/'

export const DeliveryTargetSchema = z.object({
	repository: GitHubRepositoryNameSchema,
	branch: z.string().min(1).max(255),
	base: z.string().min(1).max(255),
	directory: z.string().min(1),
})
export function supportsProjectDelivery(repositoryIdentities: readonly string[]) {
	return (
		repositoryIdentities.length > 0 &&
		repositoryIdentities.length <= 10 &&
		repositoryIdentities.every(
			(identity) =>
				identity.startsWith(GITHUB_REPOSITORY_PREFIX) &&
				GitHubRepositoryNameSchema.safeParse(identity.slice(GITHUB_REPOSITORY_PREFIX.length)).success,
		)
	)
}

export const DeliveryCommitSchema = DeliveryTargetSchema.extend({
	sha: z.string().regex(/^[a-f0-9]{40}$/),
})
export const DeliveryCheckNamesSchema = z
	.array(z.object({ workflow: z.string().min(1).max(255), job: z.string().min(1).max(255) }))
	.min(1)
	.max(30)

export const DeliveryHeadSchema = DeliveryCommitSchema.extend({
	number: z.number().int().positive(),
	merged: z.boolean(),
	// Older hosts do not report draft state. Read-only legacy reconciliation requires it.
	draft: z.boolean().optional(),
	githubChecksPassed: z.literal(true).optional(),
})
export const DELIVERY_CHECKOUT_BLOCKER =
	'Local checkout has newer/uncommitted work, a different branch, or a different repository'

export const DeliveryInspectionIssueSchema = z.enum([
	'checkout',
	'pr-missing',
	'pr-ambiguous',
	'pr-head-mismatch',
	'remote-head-mismatch',
])
export type DeliveryInspectionIssue = z.infer<typeof DeliveryInspectionIssueSchema>

export const DeliveryReviewSchema = z.object({
	sessionId: z.uuid(),
	source: z.enum(['automatic', 'local-qa']),
	verdict: z.enum(['clean', 'repair', 'uncertain', 'blocked']),
	automaticMergeAllowed: z.boolean(),
	humanCheckpointsSatisfied: z.boolean(),
	heads: z.array(DeliveryHeadSchema).min(1),
	findings: z
		.array(
			z.object({
				priority: z.enum(['P0', 'P1', 'P2', 'P3']),
				verified: z.boolean(),
				related: z.boolean(),
				detail: z.string().min(1).max(10000),
			}),
		)
		.max(100),
	evidence: z.string().min(1).max(30000),
	githubCheckBlockers: DeliveryCheckNamesSchema.optional(),
	optionalTestGaps: z.array(z.string().trim().min(1).max(500)).min(1).max(10).optional(),
})
const SlackAlertModeSchema = z.enum(['inherit', 'off'])

export const DeliveryAlertRoutesInputSchema = z
	.object({
		slackAutomationId: z.uuid().optional(),
		slackMode: SlackAlertModeSchema.optional(),
		origin: z
			.discriminatedUnion('kind', [
				z.object({ kind: z.literal('session'), sessionId: z.uuid() }),
				z.object({ kind: z.literal('slack'), automationId: z.uuid() }),
			])
			.optional(),
	})
	.refine((routes) => !routes.slackAutomationId || !routes.slackMode, {
		message: 'Choose either a specific Slack automation or a Slack mode.',
	})

export const DeliveryAlertSlackRouteSchema = z.object({
	automationId: z.uuid(),
	channelId: z.string(),
	teamId: z.string(),
	threadId: z.uuid().optional(),
	threadTs: z.string().optional(),
	localRelay: z.literal(true).optional(),
})
export type DeliveryAlertSlackRoute = z.infer<typeof DeliveryAlertSlackRouteSchema>

const DeliveryAlertReceiptSchema = z.discriminatedUnion('status', [
	z.object({ status: z.enum(['pending', 'unavailable', 'failed']) }),
	z.object({ status: z.literal('unknown'), destination: z.string().optional() }),
	z.object({ status: z.literal('delivered'), receipt: z.string().min(1), destination: z.string().optional() }),
])
export type DeliveryAlertReceipt = z.infer<typeof DeliveryAlertReceiptSchema>

export const DeliveryAlertRoutesSchema = z.object({
	slack: DeliveryAlertSlackRouteSchema.optional(),
	slackMode: SlackAlertModeSchema.optional(),
	origin: z
		.discriminatedUnion('kind', [
			z.object({ kind: z.literal('session'), sessionId: z.uuid() }),
			z.object({ kind: z.literal('slack'), route: DeliveryAlertSlackRouteSchema }),
		])
		.optional(),
})
const BlockerAlertReceiptsSchema = z.object({
	id: z.uuid(),
	slack: DeliveryAlertReceiptSchema,
	origin: DeliveryAlertReceiptSchema,
	slackRoute: z.enum(['standing', 'specific', 'off', 'unavailable']).optional(),
	standingSlackAttempt: z.string().optional(),
})

export const BOARD_REMINDER_INTERVAL_MS = 24 * 60 * 60_000

export const DeliveryBlockerAlertSchema = BlockerAlertReceiptsSchema.extend({
	openedAt: z.number().optional(),
	exhaustedAt: z.number().optional(),
	acknowledgedAt: z.number().optional(),
	reminder: BlockerAlertReceiptsSchema.extend({ reservedAt: z.number() }).optional(),
})

export const DELIVERY_DIAGNOSIS_LABEL = 'rpi:delivery-diagnosis'
export const DELIVERY_DIAGNOSIS_MODEL = 'gpt-6.2-sol'

export const DeliveryAttentionDiagnosisSchema = z
	.object({
		reason: z
			.string()
			.trim()
			.min(1)
			.max(350)
			.regex(/^[^\p{Cc}\p{Cf}]+$/u),
		nextAction: z
			.string()
			.trim()
			.min(1)
			.max(250)
			.regex(/^[^\p{Cc}\p{Cf}]+$/u),
	})
	.strict()

const ManualMergeDecisionSchema = z.object({
	id: z.uuid(),
	reviewSessionId: z.uuid(),
	ownerId: z.string().min(1),
	decidedAt: z.number(),
	heads: z.array(DeliveryHeadSchema).min(1).max(10),
	gaps: z.array(z.string().trim().min(1).max(500)).min(1).max(10),
})

const manualMergeRationale = z.string().trim().min(1).max(500)
export const ManualMergeChoiceSchema = z.discriminatedUnion('action', [
	z.object({ action: z.literal('complete'), rationale: manualMergeRationale }),
	z.object({ action: z.literal('keep-open') }),
])

export const ManualMergeCompletionSchema = z.discriminatedUnion('status', [
	ManualMergeDecisionSchema.extend({ status: z.literal('kept-open') }),
	ManualMergeDecisionSchema.extend({ status: z.literal('verifying'), rationale: manualMergeRationale }),
	ManualMergeDecisionSchema.extend({ status: z.literal('failed'), rationale: manualMergeRationale }),
	ManualMergeDecisionSchema.extend({
		status: z.literal('completed'),
		rationale: manualMergeRationale,
		verifiedAt: z.number(),
	}),
])
export type ManualMergeCompletion = z.infer<typeof ManualMergeCompletionSchema>

export const PostMergeReviewInputSchema = z.object({
	requestId: z.uuid(),
	artifactId: z.uuid(),
	checkpointEvidenceArtifactId: z.uuid().optional(),
	heads: z.array(DeliveryHeadSchema).min(1).max(10),
	humanCheckpointsSatisfied: z.literal(true),
})
export const PostMergeReviewSchema = PostMergeReviewInputSchema.extend({
	authorizedBy: z.string(),
	evidenceDigest: z.string(),
	checkpointEvidenceDigest: z.string().optional(),
	checkpointWorkRevisionDigest: z.string().optional(),
	requestedAt: z.number(),
	status: z.enum(['verifying', 'completed', 'rejected']),
	verifiedAt: z.number().optional(),
})
export type PostMergeReview = z.infer<typeof PostMergeReviewSchema>

export const AutomaticDeliverySchema = z.object({
	version: z.literal(1),
	authorizedBy: z.string(),
	authorizedAt: z.number(),
	mode: z.enum(['merge', 'pr-only', 'archive-only']),
	hostId: z.string(),
	sourceSessionId: z.uuid(),
	targets: z.array(DeliveryTargetSchema).min(1).max(10),
	policyAcknowledgement: z.string().min(1),
	phase: z.enum([
		'implementation',
		'pr',
		'inspect',
		'review',
		'repair',
		'merge',
		'archive',
		'attention',
		'archived',
		'disabled',
	]),
	passes: z.number().int().min(0).max(3),
	recoveryAttempts: z.number().int().min(0).max(1),
	managedSessionId: z.uuid().nullable(),
	managedAt: z.number(),
	claimLatencyMs: z.number().int().nonnegative().optional(),
	deliverySessionIds: z.array(z.uuid()).max(10),
	workRevision: z.string(),
	heads: z.array(DeliveryHeadSchema),
	// A continued outline must pass read-only checkout recovery before PR publication.
	outlineHandoffEventId: z.uuid().optional(),
	recoveredCommits: z.array(DeliveryCommitSchema).min(1).max(10).optional(),
	reviews: z.array(DeliveryReviewSchema).max(3),
	attention: z.string().nullable(),
	attentionDiagnosis: DeliveryAttentionDiagnosisSchema.optional(),
	attentionDuringPublication: z.boolean().optional(),
	// The original review budget still applies. Keep the one-shot marker after failure or archive.
	mergedPublicationRecovery: z.literal(true).optional(),
	observedHandoffRecovery: z.literal(true).optional(),
	attentionObservation: z
		.object({ checkedAt: z.number(), changedAt: z.number().optional(), heads: z.array(DeliveryHeadSchema).max(10) })
		.optional(),
	alertRoutes: DeliveryAlertRoutesSchema.optional(),
	blockerAlert: DeliveryBlockerAlertSchema.optional(),
	githubCheckRetryStarted: z.literal(true).optional(),
	manualMergeNotice: z
		.object({
			reviewSessionId: z.uuid(),
			readyAt: z.number(),
			blockerAlert: DeliveryBlockerAlertSchema.optional(),
		})
		.optional(),
	manualMergeOffer: z
		.object({
			id: z.uuid(),
			reviewSessionId: z.uuid(),
			workHash: z.string(),
			blockerAlert: DeliveryBlockerAlertSchema.optional(),
		})
		.optional(),
	manualMergeCompletion: ManualMergeCompletionSchema.optional(),
	postMergeReview: PostMergeReviewSchema.optional(),
	lease: z
		.object({
			id: z.uuid(),
			kind: z.enum(['inspect', 'merge', 'archive', 'recover', 'observe']),
			expiresAt: z.number(),
			revision: z.string(),
			canRecoverMergedPublication: z.literal(true).optional(),
			manualMergeDecisionId: z.uuid().optional(),
			postMergeReviewId: z.uuid().optional(),
			githubCheckRetry: DeliveryCheckNamesSchema.optional(),
		})
		.nullable(),
})
export type AutomaticDelivery = z.infer<typeof AutomaticDeliverySchema>
export type DeliveryHead = z.infer<typeof DeliveryHeadSchema>
export type DeliveryCommit = z.infer<typeof DeliveryCommitSchema>
export type DeliveryTarget = z.infer<typeof DeliveryTargetSchema>
export type DeliveryReview = z.infer<typeof DeliveryReviewSchema>

export function decodeDelivery(value: unknown): AutomaticDelivery | null {
	if (value === null || value === undefined) return null
	return AutomaticDeliverySchema.parse(typeof value === 'string' ? JSON.parse(value) : value)
}

export const MERGED_PR_ATTENTION = 'PR merged on GitHub. Verify remaining acceptance before completing this task.'

export function mergedAttentionReason(delivery: AutomaticDelivery, description?: string | null) {
	if (description !== undefined) {
		try {
			const revision: unknown = JSON.parse(delivery.workRevision)
			if (
				Array.isArray(revision) &&
				revision.length === 2 &&
				typeof revision[0] === 'string' &&
				(revision[1] === null || typeof revision[1] === 'string') &&
				revision[1] !== description
			)
				return 'PR merged. The task description changed. Verify the updated requirements before closing.'
		} catch {
			// Legacy revisions do not carry a comparable description.
		}
	}
	return MERGED_PR_ATTENTION
}

export function mergedAttentionObservation(delivery?: AutomaticDelivery) {
	const observed = delivery?.attentionObservation
	if (observed && observed.heads.length === delivery?.targets.length && observed.heads.every((head) => head.merged))
		return observed
	return undefined
}

export function sameDeliveryHeads(left: DeliveryHead[], right: DeliveryHead[]): boolean {
	const key = (head: DeliveryHead) =>
		JSON.stringify([head.repository.toLowerCase(), head.branch, head.base, head.directory, head.number, head.sha])
	return (
		left.length > 0 &&
		left.length === right.length &&
		left.map(key).sort().join('\n') === right.map(key).sort().join('\n')
	)
}

export function describeManualMergeOffer(delivery: AutomaticDelivery | null) {
	const offer = delivery?.manualMergeOffer
	const review = delivery?.reviews.at(-1)
	const observation = delivery?.attentionObservation
	if (
		delivery?.mode !== 'pr-only' ||
		delivery.phase !== 'attention' ||
		!offer ||
		!observation ||
		!review?.optionalTestGaps ||
		review.sessionId !== offer.reviewSessionId ||
		!sameDeliveryHeads(review.heads, observation.heads) ||
		observation.heads.some((head) => !head.merged || head.draft !== false)
	)
		return null
	return { id: offer.id, heads: observation.heads, gaps: review.optionalTestGaps }
}

export function deliveryReviewVerdict(review: DeliveryReview): 'clean' | 'repair' | 'attention' {
	if (!review.humanCheckpointsSatisfied) return 'attention'
	if (review.verdict === 'blocked' || review.verdict === 'uncertain') return 'attention'
	if (review.findings.some((finding) => !finding.verified)) return 'attention'
	if (review.findings.some((finding) => !finding.related && (finding.priority === 'P0' || finding.priority === 'P1')))
		return 'attention'
	if (review.findings.some((finding) => finding.related && ['P0', 'P1', 'P2'].includes(finding.priority)))
		return 'repair'
	if (review.verdict === 'repair' && review.findings.length === 0) return 'attention'
	return 'clean'
}
