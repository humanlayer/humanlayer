import type { Session } from '@humanlayer/db/tables/sessions'
import {
	getContextWindowUsagePercentage,
	resolveEffectiveContextWindow,
} from '@humanlayer/schemas/effect/model-context'
import { Effect } from 'effect'
import { toast } from 'sonner'
import { uuidv7 } from 'uuidv7'

import { readApi } from '@/app/query'
import type { RiptideApiClient } from '@/orpc/client'

export type SendIntent = 'send' | 'queue' | 'interrupt_and_send'

/** Post a message to a session as if the user typed it. */
export async function sendToSession(api: RiptideApiClient, sessionId: string, text: string, intent: SendIntent) {
	const result = await api.sessions.v2.continue({
		sessionId,
		messageId: uuidv7(),
		eventId: uuidv7(),
		text,
		intent,
	})
	if (result.kind === 'rejected') throw new Error(result.reason)
}

export type ContextUsage = { percent: number; tokens: number; limit: number }

type ContextSession = Pick<Session, 'context_window_limit' | 'context_window_tokens' | 'provider' | 'model'>

/**
 * How full the context window is, or null before the agent reports any tokens. The window comes from the
 * shared resolver the standard badge uses, so a session without a reported limit falls back to its model's.
 */
export function contextUsage(session: ContextSession): ContextUsage | null {
	const tokens = session.context_window_tokens
	if (!tokens) return null
	const limit = resolveEffectiveContextWindow({
		provider: session.provider,
		model: session.model,
		runtimeContextWindow: session.context_window_limit,
	})
	return { percent: getContextWindowUsagePercentage(session.provider, tokens, limit), tokens, limit }
}

export function contextPercent(session: ContextSession): number | null {
	return contextUsage(session)?.percent ?? null
}

/** The usual toast pair for a request named by a short verb phrase, such as "Open a PR". */
export function askToast(request: string) {
	return {
		sent: `Asked the agent to ${request.charAt(0).toLowerCase()}${request.slice(1)}`,
		queued: `${request} queued. It sends when the agent finishes.`,
	}
}

// `useAskAgent(sessionId).ask(text, toasts)` for a Command body: posts `text` to the session as if the user typed it
// (a busy session queues it, so `running` says which toast applies), says what happened in a toast, and resolves to
// whether the message went out. The toasts go through Sonner, which `SonnerToastBridge` forwards to the minimalist
// toast, so they outlive the component that asked. `running` is `isBusy(session.status)` when the Command was issued.
export const askAgentEffect = (input: {
	readonly sessionId: string | null
	readonly text: string
	readonly running: boolean
	readonly toast: { readonly sent: string; readonly queued: string; readonly failed?: string | undefined }
}): Effect.Effect<boolean> =>
	Effect.tryPromise(async () => {
		if (!input.sessionId) {
			throw new Error('No session to send to')
		}
		await sendToSession(readApi().client, input.sessionId, input.text, input.running ? 'queue' : 'send')
	}).pipe(
		Effect.matchEffect({
			onSuccess: () =>
				Effect.sync(() => {
					toast(input.running ? input.toast.queued : input.toast.sent)
					return true
				}),
			onFailure: () =>
				Effect.sync(() => {
					toast(input.toast.failed ?? 'Could not send that to the agent. Try again.')
					return false
				}),
		}),
	)
