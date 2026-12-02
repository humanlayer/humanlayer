import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { isDefinedError } from '@orpc/client'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { QueuedMessagesPane } from '@/components/QueuedMessagesPane.ui'
import { mutate, readApi } from '@/effect-ui/query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { optimisticMutation } from '@/hooks/useOptimisticMutation.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import {
	type SessionQueuedMessages as QueuedMessagesRead,
	sessionQueuedMessagesStream,
} from '@/hooks/useSessionQueuedMessages.ui'
import { captureException } from '@/integrations/sentry/sentry'
import { getSenderPresentation } from '@/lib/sender-presentation'

import type { SessionDetailContextValue } from './SessionDetailProvider.ui'

type SessionActions = SessionDetailContextValue['sessionActions']
type UpdateQueuedMessageAction = SessionActions['updateQueuedMessage']
type DeleteQueuedMessageAction = SessionActions['deleteQueuedMessage']

// What the React pane read from `useSessionDetail()`: the parent reads the context and passes it in.
// `showSenderNames` is `conversation.showSenderNames`; the two actions are `sessionActions.updateQueuedMessage` and
// `sessionActions.deleteQueuedMessage`.
export const SessionQueuedMessagesProps = Schema.Struct({
	sessionId: Schema.String,
	canManageSession: Schema.Boolean,
	canSendPrompt: Schema.Boolean,
	showSenderNames: Schema.Boolean,
	updateQueuedMessage: opaque<UpdateQueuedMessageAction>(),
	deleteQueuedMessage: opaque<DeleteQueuedMessageAction>(),
})

// `sendControls.handleSendNow(id)`: the parent runs it.
export const SessionQueuedMessagesEvents = UiSchema.TaggedEnum({ RequestedSendNow: { id: Schema.String } })

const SessionQueuedMessagesMessage = UiSchema.TaggedEnum({
	ChangedOrgMembers: { members: opaque<OrgMembersState>() },
	ChangedQueuedMessages: { queued: opaque<QueuedMessagesRead>() },
	ChangedPreferBatchQueueDelivery: { enabled: Schema.Boolean },
	ClickedToggle: {},
	ClickedDelete: { id: Schema.String },
	ClickedSendNow: { id: Schema.String },
	EditedMessage: { id: Schema.String, text: Schema.String },
	ToggledBatchPreference: { checked: Schema.Boolean },
})

const errorOf = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)))

const UpdatePreferBatchQueueDelivery = Command.make(
	'app/session-queued-messages/UpdatePreferBatchQueueDelivery',
	{ args: { checked: Schema.Boolean } },
	({ checked }) =>
		Effect.sync(() => {
			const settings = useSettingsStore.getState()
			settings.setPreferBatchQueueDelivery(checked)
			settings.markMutationInFlight()
		}).pipe(
			Effect.andThen(
				Effect.suspend(() =>
					mutate(readApi().queryClient.auth.user.settings.update.mutationOptions(), {
						preferBatchQueueDelivery: checked,
					}),
				),
			),
			Effect.matchEffect({
				onSuccess: (data) =>
					Effect.sync(() => {
						useSettingsStore.setState({ _lastMutationAt: 0 })
						useSettingsStore.getState().applyServerSettings(data)
					}),
				onFailure: (error) =>
					Effect.sync(() => {
						useSettingsStore.setState({ _lastMutationAt: 0 })
						if (isDefinedError(error) && error.code === 'FEATURE_DISABLED_BY_ORG') {
							toast.error('Feature disabled by organization')
						}
					}),
			}),
			Effect.as(Component.noop),
		),
)

// Edits race against delivery: if the message was already sent, the server rejects with QUEUED_MESSAGE_UPDATE_FAILED and
// the optimistic edit rolls back.
const UpdateQueuedMessage = Command.make(
	'app/session-queued-messages/UpdateQueuedMessage',
	{
		args: {
			sessionId: Schema.String,
			action: opaque<UpdateQueuedMessageAction>(),
			queuedMessageId: Schema.String,
			text: Schema.String,
		},
	},
	({ sessionId, action, queuedMessageId, text }) =>
		optimisticMutation(action, { sessionId, queuedMessageId, text }).pipe(
			Effect.matchEffect({
				onSuccess: () => Effect.void,
				onFailure: (err) =>
					Effect.sync(() => {
						// SAFETY: a defined oRPC error carries its `code`.
						if (isDefinedError(err) && (err as { code?: string }).code === 'QUEUED_MESSAGE_UPDATE_FAILED') {
							toast.error('That message was already sent and can no longer be edited')
							return
						}
						toast.error('Could not update queued message')
						captureException(errorOf(err), {
							tags: { error_type: 'queued_message_update_failed' },
							extra: { sessionId },
						})
					}),
			}),
			Effect.as(Component.noop),
		),
)

const DeleteQueuedMessage = Command.make(
	'app/session-queued-messages/DeleteQueuedMessage',
	{ args: { sessionId: Schema.String, action: opaque<DeleteQueuedMessageAction>(), queuedMessageId: Schema.String } },
	({ sessionId, action, queuedMessageId }) =>
		optimisticMutation(action, { sessionId, queuedMessageId }).pipe(
			Effect.matchEffect({
				onSuccess: () => Effect.void,
				onFailure: (err) =>
					Effect.sync(() => {
						toast.error('Could not remove queued message')
						captureException(errorOf(err), {
							tags: { error_type: 'queued_message_delete_failed' },
							extra: { sessionId },
						})
					}),
			}),
			Effect.as(Component.noop),
		),
)

const noMembers: OrgMembersState = { membersMap: new Map(), isLoading: true }

// The queued-messages pane above the continue-session editor. Owns the queue data, the open/collapsed state, and the
// batch-delivery preference mutation. Draws nothing when the queue is empty. Draw it as
// `SessionQueuedMessages(h, { props, onEmit: { RequestedSendNow: ({ id }) => msg } })`.
export const SessionQueuedMessages = Html.component({
	name: 'SessionQueuedMessages',
	props: SessionQueuedMessagesProps,
	model: Schema.Struct({
		members: opaque<OrgMembersState>(),
		queued: opaque<QueuedMessagesRead>(),
		preferBatchQueueDelivery: Schema.Boolean,
		isOpen: Schema.Boolean,
	}),
	message: SessionQueuedMessagesMessage,
	events: SessionQueuedMessagesEvents,
}).make({
	init: () => ({
		members: noMembers,
		queued: { messages: [], count: 0 },
		preferBatchQueueDelivery: useSettingsStore.getState().preferBatchQueueDelivery,
		isOpen: true,
	}),
	update: {
		ChangedOrgMembers: ($, { members }) => $.evolve({ members }),
		ChangedQueuedMessages: ($, { queued }) => $.evolve({ queued }),
		ChangedPreferBatchQueueDelivery: ($, { enabled }) => $.evolve({ preferBatchQueueDelivery: enabled }),
		ClickedToggle: ($) => $.evolve({ isOpen: (open) => !open }),
		ClickedDelete: ($, { id }) =>
			$.props.canSendPrompt
				? $.run(
						DeleteQueuedMessage.make({
							sessionId: $.props.sessionId,
							action: $.props.deleteQueuedMessage,
							queuedMessageId: id,
						}),
					)
				: $.model,
		ClickedSendNow: ($, { id }) =>
			$.props.canSendPrompt ? $.emit(SessionQueuedMessagesEvents.RequestedSendNow({ id })) : $.model,
		EditedMessage: ($, { id, text }) =>
			$.props.canSendPrompt
				? $.run(
						UpdateQueuedMessage.make({
							sessionId: $.props.sessionId,
							action: $.props.updateQueuedMessage,
							queuedMessageId: id,
							text,
						}),
					)
				: $.model,
		ToggledBatchPreference: ($, { checked }) =>
			$.props.canManageSession ? $.run(UpdatePreferBatchQueueDelivery.make({ checked })) : $.model,
	},
	subscriptions: ({ props }) => [
		Subscription.make(
			'org-members',
			orgMembersStream().pipe(
				Stream.map((members) => SessionQueuedMessagesMessage.ChangedOrgMembers({ members })),
			),
		),
		Subscription.make('queued-messages', [props.sessionId], ([sessionId]) =>
			sessionQueuedMessagesStream(sessionId ?? undefined).pipe(
				Stream.map((queued) => SessionQueuedMessagesMessage.ChangedQueuedMessages({ queued })),
			),
		),
		Subscription.make(
			'prefer-batch-queue-delivery',
			zustandStream(useSettingsStore, (state) => state.preferBatchQueueDelivery).pipe(
				Stream.map((enabled) => SessionQueuedMessagesMessage.ChangedPreferBatchQueueDelivery({ enabled })),
			),
		),
	],
	view: (h, model) => {
		const { canManageSession, canSendPrompt, showSenderNames } = h.props
		const { messages, count } = model.queued
		if (count === 0) {
			return h.text('')
		}
		return h.div.class('shrink-0 pt-2').children(
			QueuedMessagesPane(h, {
				messages: messages.map((message) => ({
					...message,
					sender: message.user_id
						? getSenderPresentation(model.members.membersMap.get(message.user_id))
						: undefined,
				})),
				showSenderNames,
				isOpen: model.isOpen,
				preferBatchQueueDelivery: model.preferBatchQueueDelivery,
				capabilities: {
					canDelete: canSendPrompt,
					canSendNow: canSendPrompt,
					canEdit: canSendPrompt,
					canChangeBatchPreference: canManageSession,
				},
				onToggle: () => SessionQueuedMessagesMessage.ClickedToggle(),
				onDelete: (id) => SessionQueuedMessagesMessage.ClickedDelete({ id }),
				onSendNow: (id) => SessionQueuedMessagesMessage.ClickedSendNow({ id }),
				onEdit: (id, text) => SessionQueuedMessagesMessage.EditedMessage({ id, text }),
				onPreferBatchQueueDeliveryChange: (checked) =>
					SessionQueuedMessagesMessage.ToggledBatchPreference({ checked }),
			}),
		)
	},
})
