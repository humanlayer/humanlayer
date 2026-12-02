import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { type InitialQueryBuilder, inArray, type QueryBuilder } from '@tanstack/db'
import { Schema, Stream } from 'effect'

import type { SyncContextValue } from '@/components/providers/SyncProvider.ui'
import { type LiveQueryRead, noLiveQueryRead, syncLiveQueryStream } from '@/effect-ui/live-query.ui'

import { HostActiveSessions } from './HostActiveSessions.ui'

const ID_SEPARATOR = ','

const sessionsQuery = (q: InitialQueryBuilder, sync: SyncContextValue, ids: readonly string[]) =>
	q
		.from({ sessions: sync.sessionsCollection })
		.where(({ sessions }) => inArray(sessions.id, [...ids]))
		.select(({ sessions }) => ({
			id: sessions.id,
			title: sessions.title,
			summary: sessions.summary,
		}))

type ContextOf<Q> = Q extends QueryBuilder<infer C> ? C : never
type SessionsRead = LiveQueryRead<ContextOf<ReturnType<typeof sessionsQuery>>>

const HostActiveSessionsWiredMessage = UiSchema.TaggedEnum({
	ChangedSessions: { read: opaque<SessionsRead>() },
})

export const HostActiveSessionsWiredProps = Schema.Struct({
	sessionCount: Schema.Number,
	// Absent when the daemon does not report which sessions it runs.
	activeSessionIds: Schema.optional(Schema.Array(Schema.String)),
})

// `HostActiveSessionsWired(h, { props: { sessionCount, activeSessionIds } })`: looks the active sessions' titles up in the
// synced sessions and draws `HostActiveSessions`.
export const HostActiveSessionsWired = Html.component({
	name: 'HostActiveSessionsWired',
	props: HostActiveSessionsWiredProps,
	model: Schema.Struct({ read: opaque<SessionsRead>() }),
	message: HostActiveSessionsWiredMessage,
}).make({
	init: () => ({ read: noLiveQueryRead<ContextOf<ReturnType<typeof sessionsQuery>>>() }),
	update: {
		ChangedSessions: ($, { read }) => $.evolve({ read }),
	},
	subscriptions: ({ props }) => {
		const idsKey = props.activeSessionIds === undefined ? '' : props.activeSessionIds.join(ID_SEPARATOR)
		return [
			Subscription.make('sessions', [idsKey], ([idsKey]) =>
				syncLiveQueryStream((q, sync) =>
					idsKey === '' ? undefined : sessionsQuery(q, sync, idsKey.split(ID_SEPARATOR)),
				).pipe(Stream.map((read) => HostActiveSessionsWiredMessage.ChangedSessions({ read }))),
			),
		]
	},
	view: (h, model) => {
		const { sessionCount, activeSessionIds } = h.props
		const sessionsById = new Map((model.read.data ?? []).map((session) => [session.id, session]))
		const sessions = activeSessionIds?.flatMap((id) => {
			const session = sessionsById.get(id)
			if (!session) {
				return []
			}
			return [{ id, title: session.title || session.summary || 'No title' }]
		})
		return HostActiveSessions(h, { props: { sessionCount, sessions } })
	},
})
