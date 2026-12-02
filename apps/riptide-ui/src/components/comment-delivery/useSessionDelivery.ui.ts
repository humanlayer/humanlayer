import type { ArtifactDeliveryCapability } from '@humanlayer/ui/artifact-viewer-v2'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Data, Effect } from 'effect'
import { toast } from 'sonner'
import { uuidv7 } from 'uuidv7'

import { SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { readApi } from '@/effect-ui/query.ui'

export type SessionDeliveryAcceptance =
	| { kind: 'queued'; transactionId: string }
	| { kind: 'continued'; transactionId: string }
	| { kind: 'rejected'; reason: string }

export interface SessionDeliveryMessages {
	/** Toasted on the server's answer, never on the client's intent. */
	readonly sent: string
	readonly queued: string
	readonly copied?: string
}

// What the server or the sync layer rejected a delivery with.
export class SessionDeliveryError extends Data.TaggedError('SessionDeliveryError')<{ readonly cause: unknown }> {}

type AcceptedDelivery = Exclude<SessionDeliveryAcceptance, { kind: 'rejected' }>

const TOAST_DURATION_MS = 3000

// `useSessionDelivery(capability, messages)` as three Effects for Command bodies; the hook's `capability` and `messages`
// are the arguments. The types and the messages' shape are above.

// `dispatch(text)`: hands the text to the session, queued behind a running agent or sent to an idle one.
export const dispatchSessionDelivery = (
	capability: ArtifactDeliveryCapability,
	text: string,
): Effect.Effect<SessionDeliveryAcceptance, SessionDeliveryError> =>
	Effect.suspend(() => {
		if (capability.kind === 'copy') {
			return Effect.succeed<SessionDeliveryAcceptance>({ kind: 'rejected', reason: 'no_session' })
		}
		const { client } = readApi()
		return Effect.tryPromise({
			try: () =>
				client.sessions.v2.continue({
					sessionId: capability.sessionId,
					messageId: uuidv7(),
					eventId: uuidv7(),
					text,
					intent: capability.kind === 'queue' ? 'queue' : 'send',
				}),
			catch: (cause) => new SessionDeliveryError({ cause }),
		})
	})

// `confirm(acceptance)`: reports what the server did and confirms the optimistic row it wrote.
export const confirmSessionDelivery = (
	acceptance: AcceptedDelivery,
	messages: SessionDeliveryMessages,
): Effect.Effect<void, SessionDeliveryError> =>
	Effect.suspend(() => {
		const syncInternal = readBridge(SyncInternalBridge)
		if (syncInternal === null) {
			return Effect.fail(new SessionDeliveryError({ cause: new Error('Sync is not ready') }))
		}
		const { confirmTx } = syncInternal
		const confirmed = acceptance.kind === 'queued' ? messages.queued : messages.sent
		return Effect.sync(() => {
			toast.success(confirmed, { duration: TOAST_DURATION_MS })
		}).pipe(
			Effect.andThen(
				Effect.tryPromise({
					try: () =>
						acceptance.kind === 'queued'
							? confirmTx.queuedMessages(acceptance.transactionId)
							: confirmTx.sessions(acceptance.transactionId),
					catch: (cause) => new SessionDeliveryError({ cause }),
				}),
			),
		)
	})

// `copy(text)`: the fallback when no agent can take the text; answers false when the clipboard refused.
export const copySessionDelivery = (text: string, messages: SessionDeliveryMessages): Effect.Effect<boolean> =>
	Effect.tryPromise(() => navigator.clipboard.writeText(text)).pipe(
		Effect.as(true),
		Effect.tap(() =>
			Effect.sync(() => {
				if (messages.copied) {
					toast.success(messages.copied, { duration: TOAST_DURATION_MS })
				}
			}),
		),
		Effect.catch(() => Effect.succeed(false)),
	)
