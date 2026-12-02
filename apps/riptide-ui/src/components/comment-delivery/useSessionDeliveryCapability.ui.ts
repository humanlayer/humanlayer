import type { Session } from '@humanlayer/db/tables/sessions'
import type { ArtifactDeliveryCapability } from '@humanlayer/ui/artifact-viewer-v2'
import { eq } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

/**
 * Whether a session's agent takes a message now, takes it queued, or takes none at all. The one
 * reading of session status behind every delivery control; a caller that must also prove the
 * session belongs to a particular task adds that check on top.
 */
export function getSessionDeliveryCapability(
	session: Pick<Session, 'id' | 'status'> | null | undefined,
): ArtifactDeliveryCapability {
	if (!session) return { kind: 'copy' }
	if (
		session.status === 'running' ||
		session.status === 'needs_approval' ||
		session.status === 'waiting_for_usage_limit'
	) {
		return { kind: 'queue', sessionId: session.id }
	}
	if (
		session.status === 'ready_for_input' ||
		session.status === 'interrupted' ||
		session.status === 'failed' ||
		session.status === 'lost'
	) {
		return { kind: 'send', sessionId: session.id }
	}
	return { kind: 'copy' }
}

// `useSessionRow(sessionId)` as a Stream of the session row, null while it has not synced or there is no id (schema: `opaque<Session | null>()`).
//   Subscription.make('session-row', [sessionId ?? null], ([sessionId]) =>
//     sessionRowStream(sessionId ?? undefined).pipe(Stream.map(ChangedSessionRow)))
export const sessionRowStream = (sessionId: string | undefined): Stream.Stream<Session | null> =>
	syncLiveQueryStream((q, { sessionsCollection }) =>
		sessionId
			? q.from({ sessions: sessionsCollection }).where(({ sessions }) => eq(sessions.id, sessionId))
			: undefined,
	).pipe(
		// SAFETY: the sessions collection holds session rows.
		Stream.map((read) => (read.data?.[0] as Session | undefined) ?? null),
	)

export const sameCapability = (left: ArtifactDeliveryCapability, right: ArtifactDeliveryCapability): boolean =>
	left.kind === right.kind && (left.kind === 'copy' || (right.kind !== 'copy' && left.sessionId === right.sessionId))

// `useSessionDeliveryCapability({ sessionId })` as a Stream of the capability (schema: `opaque<ArtifactDeliveryCapability>()`).
// `getSessionDeliveryCapability` is the pure reading of a row, above.
export const sessionDeliveryCapabilityStream = (
	sessionId: string | undefined,
): Stream.Stream<ArtifactDeliveryCapability> =>
	sessionRowStream(sessionId).pipe(Stream.map(getSessionDeliveryCapability), Stream.changesWith(sameCapability))
