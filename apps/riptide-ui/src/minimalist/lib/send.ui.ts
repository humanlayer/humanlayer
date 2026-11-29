import { Effect } from 'effect'
import { toast } from 'sonner'

import { readApi } from '@/effect-ui/query.ui'

import { sendToSession } from './send'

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
