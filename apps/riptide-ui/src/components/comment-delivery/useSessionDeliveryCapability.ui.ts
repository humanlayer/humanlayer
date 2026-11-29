import type { Session } from '@humanlayer/db/tables/sessions'
import type { ArtifactDeliveryCapability } from '@humanlayer/ui/artifact-viewer-v2'
import { eq } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

import { getSessionDeliveryCapability } from './useSessionDeliveryCapability'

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
// `getSessionDeliveryCapability` is the pure reading of a row, still exported by the hook's file.
export const sessionDeliveryCapabilityStream = (
	sessionId: string | undefined,
): Stream.Stream<ArtifactDeliveryCapability> =>
	sessionRowStream(sessionId).pipe(Stream.map(getSessionDeliveryCapability), Stream.changesWith(sameCapability))
