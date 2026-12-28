import { LaunchableCodingAgentZodSchema } from '@humanlayer/schemas/coding-agent'
import { SessionErrorReasonSchema } from '@humanlayer/schemas/zod/session/session-error-reason'
import { SessionStatusSchema } from '@humanlayer/schemas/zod/session/session-status'
import z from 'zod/v4'

import { contractBuilder } from '../../contract-builder'

const TokenCountSchema = z.number().int().nonnegative()

export const SESSION_RUN_OCCUPIED_STATUSES = [
	'launching',
	'running',
	'needs_approval',
	'waiting_for_usage_limit',
	'interrupt_requested',
] as const

export const ModelTokenUsageSchema = z.object({
	input_tokens: TokenCountSchema,
	output_tokens: TokenCountSchema,
	cache_read_input_tokens: TokenCountSchema.optional(),
	cache_creation_input_tokens: TokenCountSchema.optional(),
})

export const SessionModelUsageSchema = z.record(z.string(), ModelTokenUsageSchema)

const RunAttempt = z.object({ attemptId: z.uuid(), numEvents: z.number().int().nonnegative() })

export const UpdateSessionInputSchema = z
	.object({
		sessionId: z.uuid(),

		// Optional fields that can be updated
		codingAgentSessionId: z.string().optional(),
		// `lost` is derived by the API from missed heartbeats; a daemon never reports it.
		status: SessionStatusSchema.exclude(['lost']).optional(),
		// Fence late provider status writes against replacement sessions, even after events advance.
		runOwnerId: z.uuid().optional(),
		// Claim without sending `status`: an older API cannot accidentally mark it launching.
		runClaim: RunAttempt.extend({
			// Older daemons only claimed CodeLayer sessions.
			codingAgent: LaunchableCodingAgentZodSchema.optional(),
			status: z.enum(['ready_for_launch', 'waiting_for_workspace', 'resuming']),
			capacity: z.number().int().min(0).max(3),
			writerCapacity: z.number().int().min(1).max(3).optional(),
			worktrees: z
				.array(
					z.object({
						sessionId: z.uuid(),
						path: z.string(),
						branch: z.string(),
						homeDirectory: z.string().optional(),
					}),
				)
				.max(3),
		}).optional(),
		// Acknowledge an interrupt or release a claim that never reached an executor.
		// Do not send `status` with this field: an older API must not apply an unguarded update.
		runRelease: RunAttempt.extend({ claimed: z.boolean() }).optional(),
		// Only the winning daemon may enter running after subscribing to interrupts.
		runStart: RunAttempt.extend({ probe: z.boolean() }).optional(),
		model: z.string().optional(),
		resolvedModel: z.string().optional(),
		errorMessage: z.string().optional(),
		/** Typed failure classification; the UI switches on this instead of parsing errorMessage. Null clears it. */
		errorReason: SessionErrorReasonSchema.nullable().optional(),
		contextWindowTokens: z.number().int().optional(),
		contextWindowLimit: z.number().int().optional(),
		isCompacting: z.boolean().optional(),
		totalCostUsd: z.number().optional(),
		modelUsage: SessionModelUsageSchema.optional(),
		/**
		 * Idempotency key for the usage report carried by totalCostUsd/modelUsage.
		 *
		 * Each coding-agent run reports per-run usage totals (the SDK's cumulative counters reset when
		 * a session is resumed with a fresh query), so the API accumulates them into the session totals.
		 * The daemon's oRPC client retries failed calls with an identical payload; this key lets the API
		 * skip re-applying a usage report it has already merged. When omitted, the API falls back to the
		 * legacy overwrite behavior.
		 */
		usageReportKey: z.string().optional(),
	})
	.refine((input) => [input.runClaim, input.runStart, input.runRelease, input.status].filter(Boolean).length <= 1)

export const UpdateSessionOutputSchema = z.object({
	success: z.boolean(),
	transactionId: z.string(),
	runClaim: z
		.enum([
			'claimed',
			'started',
			'stale',
			'worker-limit',
			'writer-limit',
			'task-conflict',
			'checkout-conflict',
			'dependency-conflict',
			'unknown-scope',
		])
		.optional(),
})

export const updateSessionContract = contractBuilder.input(UpdateSessionInputSchema).output(UpdateSessionOutputSchema)
