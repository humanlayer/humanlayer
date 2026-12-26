import { LaunchableCodingAgentZodSchema } from '@humanlayer/schemas/coding-agent'
import { sessionCommand } from '@humanlayer/session-sdk-sessions'
import { Effect } from 'effect'

import type { DaemonServices } from '@/agents/claudecode/types'
import { parseSessionForExecution, runSession, type SessionContinuationKind } from '@/agents/shared/run-session'
import type { SessionChangeMessage } from '@/collections/types'
import { ClaudeSessions } from '@/effects/services/claude-sessions/claude-sessions.service'
import { foldAdmissionPolicyFor } from '@/effects/services/fold-sessions/fold-session-executor'
import logger from '@/logger'

import { claimSessionRun, usesSessionRunAdmission } from './claim-session-run'

/**
 * Determine if we should treat an event as a session continuation
 */
export function shouldContinueSession(change: SessionChangeMessage) {
	if (sessionCommand(change)?.kind !== 'continue') return false
	logger.info(
		`${change.type === 'insert' ? 'Insert' : 'Update'} for session ${change.value.id} synced with status resuming`,
	)
	return true
}

/**
 * Only a synchronized update carrying the prior row proves `lost → resuming`. An insert already in
 * `resuming` has no such evidence, so it stays an ordinary continuation.
 */
export function continuationKindFor(change: SessionChangeMessage): SessionContinuationKind {
	const command = sessionCommand(change)
	return command?.kind === 'continue' ? command.resume : 'ordinary'
}

/**
 * Handler for when a session should be continued.
 * Receives DaemonServices via dependency injection from subscriptions.ts.
 */
export async function handleContinueSession(
	change: SessionChangeMessage,
	services: DaemonServices,
	signal?: AbortSignal,
) {
	const requested = change.value
	if (services.automationTargetSessionId !== undefined && requested.id !== services.automationTargetSessionId) return
	const admission = usesSessionRunAdmission(requested.coding_agent)
	const claimed = admission ? await claimSessionRun({ session: requested, services, signal }) : undefined
	if (admission && !claimed) return
	const session = claimed?.session ?? requested

	// Parse the agent against the set the daemon can actually run. Anything outside it — opencode
	// today — is rejected until its execution path lands. See
	// .humanlayer/tasks/putting-fold-in-humanlayer/06-structure-outline-fold-agent-platform.md.
	const launchableAgent = LaunchableCodingAgentZodSchema.safeParse(session.coding_agent)
	if (!launchableAgent.success) {
		logger.error(
			`Coding agent ${session.coding_agent} is not supported for continuing sessions yet (session ${session.id})`,
		)
		await services.orpc.sessions.update({
			sessionId: session.id,
			runOwnerId: claimed?.attempt.attemptId,
			status: 'failed',
			errorMessage: `The ${session.coding_agent} coding agent is not currently supported.`,
		})
		return
	}

	// Claude resumes through its provider session ID. CodeLayer and Fold resume from Riptide-owned state.
	// An interrupted admitted launch can drain a replacement before the SDK has ever initialized.
	if (!claimed && launchableAgent.data === 'claude' && !session.coding_agent_session_id) {
		logger.error(`Unable to continue session ${session.id} - no coding_agent_session_id is available`)
		await services.orpc.sessions.update({
			sessionId: session.id,
			status: 'failed',
			errorMessage: 'Unable to locate coding agent session ID.',
			errorReason: 'start_failed',
		})
		return
	}

	const markSessionRunningBeforeDelivery = async () => {
		await services.orpc.sessions.update({
			sessionId: session.id,
			status: 'running',
		})
	}
	if (launchableAgent.data === 'fold') {
		const typedSession = parseSessionForExecution(session)
		if (!typedSession) {
			logger.error({ sessionId: session.id }, 'Received an invalid session from the sync collection')
			await services.orpc.sessions.update({
				sessionId: session.id,
				runOwnerId: claimed?.attempt.attemptId,
				status: 'failed',
				errorMessage: 'Session data could not be validated before continuation.',
			})
			return
		}
		const continuationKind = continuationKindFor(change)
		// Correlates with the sweeper's `lost_session_batch_completed.transitions[].id` and the
		// runner's `fold_prompt_admission` / `fold_prompt_lifecycle` records by session ID.
		logger.info(
			{
				session_id: session.id,
				change_type: change.type,
				previous_status: change.previousValue?.status ?? null,
				recovery_policy: foldAdmissionPolicyFor(continuationKind),
			},
			'fold_continuation_received',
		)
		// No early `running` report: the Fold runner reports it once this prompt owns the session.
		await runSession({
			session: typedSession,
			resumeSessionId: session.id,
			services,
			continuationKind,
			execute: services.executors.fold,
			runAttempt: claimed?.attempt,
		})
		return
	}

	if (launchableAgent.data !== 'codelayer') {
		const outcome = await services.daemonRuntime
			.runPromise(
				Effect.gen(function* () {
					const claudeSessions = yield* ClaudeSessions
					if (
						claimed &&
						(!session.coding_agent_session_id || continuationKindFor(change) === 'lost-resume')
					) {
						// A stale SDK process may still be producing results. Never relabel its
						// active turn with the successor's attempt, even when its mailbox is open.
						const stop = yield* claudeSessions.stopClaudeSession({ sessionId: session.id })
						if (
							stop === 'timed-out' ||
							stop === 'already-stopping' ||
							(yield* claudeSessions.activeSessionIds).includes(session.id)
						)
							return 'takeover-failed' as const
						return 'not-active' as const
					}
					return yield* claudeSessions.deliverFollowUpMessage({
						sessionId: session.id,
						prompt: session.prompt ?? '',
						runAttempt: claimed?.attempt,
					})
				}),
			)
			.catch((error: unknown) => {
				if (!claimed) throw error
				logger.error({ sessionId: session.id }, 'Claude continuation handoff failed')
				return 'handoff-failed' as const
			})
		if (outcome === 'takeover-failed' || outcome === 'handoff-failed') {
			await services.orpc.sessions.update({
				sessionId: session.id,
				runOwnerId: claimed?.attempt.attemptId,
				status: 'failed',
				errorMessage:
					outcome === 'handoff-failed'
						? 'Claude continuation could not be delivered.'
						: 'Cannot resume safely while the previous Claude process is still active.',
				errorReason: 'start_failed',
			})
			return
		}
		if (outcome === 'stale') return
		if (outcome === 'accepted') {
			logger.info(`Sent follow-up message to live Claude session ${session.id}`)
			return
		}
		logger.info({ sessionId: session.id, outcome }, 'Live Claude send unavailable; falling back to resume')
	}

	// Update status to running before continuing through a persisted resume.
	// An admitted executor owns this transition after it subscribes to interrupts.
	if (!claimed) {
		await markSessionRunningBeforeDelivery()
		logger.info(`Marked session ${session.id} as running and continuing`)
	}

	// Dispatch based on coding_agent
	const typedSession = parseSessionForExecution(session)
	if (!typedSession) {
		logger.error({ sessionId: session.id }, 'Received an invalid session from the sync collection')
		await services.orpc.sessions.update({
			sessionId: session.id,
			runOwnerId: claimed?.attempt.attemptId,
			status: 'failed',
			errorMessage: 'Session data could not be validated before continuation.',
		})
		return
	}
	if (launchableAgent.data === 'codelayer') {
		await runSession({
			session: typedSession,
			resumeSessionId: session.id,
			services,
			execute: services.executors.codelayer,
			runAttempt: claimed?.attempt,
		})
	} else {
		await runSession({
			session: typedSession,
			resumeSessionId: session.coding_agent_session_id ?? undefined,
			services,
			execute: services.executors.claude,
			runAttempt: claimed?.attempt,
		})
	}
}
