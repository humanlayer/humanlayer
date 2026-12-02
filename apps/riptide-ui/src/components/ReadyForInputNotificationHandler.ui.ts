import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Session } from '@humanlayer/db/tables/sessions'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { Schema, Stream } from 'effect'

import type { SyncContextValue } from '@/components/providers/SyncProvider.ui'
import { AuthBridge, SyncBridge } from '@/effect-ui/bridge-keys'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { findAutoAdvanceField } from '@/lib/auto-advance-policy'
import { logger } from '@/lib/logger'

type SessionChangeMessage = {
	type: 'insert' | 'update' | 'delete'
	value: Session
	previousValue?: Session
}

const subscribeToSessions = (sync: SyncContextValue, userId: string | null) =>
	heldStream({
		hold: () => {
			const { sessionsCollection, tasksCollection, taskUserSettingsCollection } = sync
			const subscription = sessionsCollection.subscribeChanges(
				(changes) => {
					for (const change of changes as SessionChangeMessage[]) {
						if (
							change.type !== 'update' ||
							change.previousValue?.status === 'ready_for_input' ||
							change.value.status !== 'ready_for_input'
						) {
							continue
						}
						const session = change.value
						if (userId && session.created_by !== userId) {
							continue
						}

						const taskId = session.task_id
						const autoAdvanceField = taskId ? findAutoAdvanceField(session.labels) : undefined
						const task = taskId && autoAdvanceField ? tasksCollection.state.get(taskId) : undefined
						if (task && autoAdvanceField) {
							const isOwner = task.resource_owner_user_id === userId
							const userSettings = isOwner
								? undefined
								: taskUserSettingsCollection.toArray.find(
										(settings) => settings.task_id === taskId && settings.user_id === userId,
									)
							if (userSettings?.[autoAdvanceField] ?? task[autoAdvanceField]) {
								logger.debug(
									{ sessionId: session.id, autoAdvanceField },
									'Skipping sound - auto-advance enabled',
								)
								continue
							}
						}

						const settings = useSettingsStore.getState()
						if (settings.notificationSoundsEnabled) {
							const audio = new Audio('/sounds/notification.mp3')
							audio.volume = settings.notificationVolume
							audio.play().catch(() => {})
						}
					}
				},
				{ includeInitialState: false },
			)
			return () => subscription.unsubscribe()
		},
	})

const ReadyForInputNotificationHandlerMessage = UiSchema.TaggedEnum({
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
})

// Draws nothing. Plays the notification sound when one of the user's sessions turns ready for input, unless its task
// auto-advances: `ReadyForInputNotificationHandler(h, { props: {} })`. The React effect resubscribed when the user id or a
// collection changed: the Subscription is keyed on the user id and restarts with the sync context. It waits for the
// first auth value, so it never listens with a user the React hook already knew.
export const ReadyForInputNotificationHandler = Html.component({
	name: 'ReadyForInputNotificationHandler',
	props: Schema.Struct({}),
	model: Schema.Struct({ authKnown: Schema.Boolean, userId: Schema.NullOr(Schema.String) }),
	message: ReadyForInputNotificationHandlerMessage,
}).make({
	init: () => ({ authKnown: false, userId: null }),
	update: {
		ChangedUserId: ($, { userId }) => $.evolve({ authKnown: true, userId }),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'ready-for-input-user',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ user }) => user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => ReadyForInputNotificationHandlerMessage.ChangedUserId({ userId })),
			),
		),
		model.authKnown &&
			Subscription.make('ready-for-input-sound', [model.userId], ([userId]) =>
				bridgeStream(SyncBridge).pipe(
					Stream.switchMap((sync) => (sync === null ? Stream.empty : subscribeToSessions(sync, userId))),
				),
			),
	],
	view: (h) => h.text(''),
})
