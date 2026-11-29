import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { Schema, Stream } from 'effect'

import { AuthBridge, RouterBridge, SyncBridge } from '@/effect-ui/bridge-keys'
import { pathParamStream } from '@/effect-ui/router.ui'
import { useUnreadStore } from '@/hooks/stores/unreadStore'
import { logger } from '@/lib/logger'
import { type SessionChangeMessage, shouldMarkSessionUnread } from '@/lib/shouldMarkSessionUnread'

const UnreadSessionsTrackerMessage = UiSchema.TaggedEnum({
	ChangedCurrentSession: { currentSessionId: Schema.NullOr(Schema.String) },
	ChangedUser: { userId: Schema.NullOr(Schema.String) },
})

const sessionsCollectionStream = () =>
	bridgeStream(SyncBridge).pipe(
		Stream.map((sync) => sync?.sessionsCollection ?? null),
		Stream.changesWith((left, right) => left === right),
	)

// The effect of the hook: one change subscription per (collection, current session, user), released when any of them changes.
const trackUnreadStream = (currentSessionId: string | null, userId: string | null) =>
	sessionsCollectionStream().pipe(
		Stream.switchMap((sessionsCollection) =>
			sessionsCollection === null
				? Stream.empty
				: heldStream({
						hold: () => {
							const subscription = sessionsCollection.subscribeChanges(
								(changes) => {
									// SAFETY: the sessions collection's changes carry session rows, as the hook's cast assumed.
									for (const change of changes as SessionChangeMessage[]) {
										if (!shouldMarkSessionUnread(change, currentSessionId, userId ?? undefined)) {
											continue
										}

										const sessionId = change.value.id
										logger.debug(
											{ sessionId, status: change.value.status },
											'Marking session unread',
										)
										useUnreadStore.getState().markUnread(sessionId)
									}
								},
								{ includeInitialState: false },
							)
							return () => {
								subscription.unsubscribe()
							}
						},
					}),
		),
	)

// SAFETY: route params are strings, as `pathParamStream` assumes.
const currentSessionIdNow = () =>
	hasBridge(RouterBridge)
		? ((readBridge(RouterBridge).state.matches.at(-1)?.params as Readonly<Record<string, string>> | undefined)
				?.sessionId ?? null)
		: null

const userIdNow = () => (hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null)

/**
 * Tracks transitions of sessions into ready_for_input and marks them unread
 * in the in-memory unread store. Draws nothing.
 */
export const UnreadSessionsTracker = Html.component({
	name: 'UnreadSessionsTracker',
	props: Schema.Struct({}),
	model: Schema.Struct({
		currentSessionId: Schema.NullOr(Schema.String),
		userId: Schema.NullOr(Schema.String),
	}),
	message: UnreadSessionsTrackerMessage,
}).make({
	init: ($) => $.set({ currentSessionId: currentSessionIdNow(), userId: userIdNow() }),
	update: {
		ChangedCurrentSession: ($, { currentSessionId }) => $.evolve({ currentSessionId }),
		ChangedUser: ($, { userId }) => $.evolve({ userId }),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'current-session',
			pathParamStream('sessionId').pipe(
				Stream.map((sessionId) =>
					UnreadSessionsTrackerMessage.ChangedCurrentSession({ currentSessionId: sessionId ?? null }),
				),
			),
		),
		Subscription.make(
			'user',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => UnreadSessionsTrackerMessage.ChangedUser({ userId })),
			),
		),
		Subscription.make('track-unread', [model.currentSessionId, model.userId], ([currentSessionId, userId]) =>
			trackUnreadStream(currentSessionId, userId),
		),
	],
	view: (h) => h.text(''),
})
