import z from 'zod/v4'

import { DeliveryBlockerAlertSchema, type AutomaticDelivery } from './automatic-delivery'
import { decodeJsonColumn } from './decode-json-column'

const Timestamp = z.number().int().min(0).max(8_640_000_000_000_000)
const text = (limit: number) => z.string().trim().min(1).max(limit)

const TaskAttentionDetails = z.object({
	kind: z.enum(['owner_input', 'external_wait']),
	reason: text(500),
	responsible: text(160),
	nextAction: text(500),
	evidence: text(2000).optional(),
	followUpAt: Timestamp.optional(),
})

function validFollowUp(attention: z.infer<typeof TaskAttentionDetails>) {
	return attention.kind === 'external_wait' || attention.followUpAt === undefined
}

const followUpError = { path: ['followUpAt'], message: 'Only an external wait can have a follow-up date.' }
export const TaskAttentionInputSchema = TaskAttentionDetails.refine(validFollowUp, followUpError)

export const TaskAttentionNoticeSchema = DeliveryBlockerAlertSchema.pick({
	id: true,
	slack: true,
	origin: true,
	slackRoute: true,
	standingSlackAttempt: true,
	reminder: true,
}).extend({ reservedAt: Timestamp })

export const TaskAttentionSchema = TaskAttentionDetails.extend({
	id: z.uuidv7(),
	revision: z.number().int().positive(),
	authorizedBy: z.string().min(1),
	openedAt: Timestamp,
	updatedAt: Timestamp,
	acknowledgedAt: Timestamp.optional(),
	resolvedAt: Timestamp.optional(),
	notice: TaskAttentionNoticeSchema.optional(),
}).refine(validFollowUp, followUpError)

export type TaskAttention = z.infer<typeof TaskAttentionSchema>
export type TaskAttentionNotice = z.infer<typeof TaskAttentionNoticeSchema>

/** Task sync may encode JSONB as a string. Treat absent legacy state as empty. */
export function decodeTaskAttention(value: unknown): TaskAttention | null {
	return decodeJsonColumn(TaskAttentionSchema, value)
}

/** Project the latest confirmed merge without changing the owner's original request or its authority. */
export function currentTaskAttention(attention: TaskAttention, delivery?: AutomaticDelivery | null): TaskAttention {
	const observation = delivery?.attentionObservation
	const head = observation?.heads[0]
	const tracked = delivery?.heads[0]
	if (
		attention.kind !== 'owner_input' ||
		delivery?.phase !== 'attention' ||
		delivery.authorizedBy !== attention.authorizedBy ||
		!observation ||
		observation.checkedAt < attention.updatedAt ||
		observation.heads.length !== 1 ||
		delivery.targets.length !== 1 ||
		!head?.merged ||
		head.draft !== false ||
		!tracked ||
		tracked.number !== head.number ||
		tracked.repository.toLowerCase() !== head.repository.toLowerCase() ||
		tracked.branch !== head.branch ||
		tracked.base !== head.base ||
		tracked.directory !== head.directory ||
		tracked.sha === head.sha ||
		attention.evidence?.toLowerCase() !== `https://github.com/${head.repository.toLowerCase()}/pull/${head.number}`
	)
		return attention
	// Display only. A legacy QA handoff may name a revision between the tracked and merged heads.
	const revision = /\b(?:at|commit|revision|head) ([a-f0-9]{7,40})\b/i.exec(attention.nextAction)?.[1]?.toLowerCase()
	if (
		!revision ||
		head.sha.startsWith(revision) ||
		(!tracked.sha.startsWith(revision) && !attention.reason.toLowerCase().includes('moved to ' + revision))
	)
		return attention
	return {
		...attention,
		nextAction: `Check acceptance at the merged revision ${head.sha.slice(0, 8)} and confirm outstanding approvals. Earlier request for ${revision} — ${attention.nextAction}`,
	}
}
