import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { Pencil, Send, Trash2 } from 'lucide'

import { readApi } from '@/effect-ui/query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import type { useBrowserAuth } from '@/hooks/use-browser-auth'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import {
	batchQueueDeliveryStream,
	batchQueueSaveFailedMessage,
	setBatchQueueDelivery,
} from '@/minimalist/lib/batch-queue.ui'
import { plural } from '@/minimalist/lib/format'
import {
	ActionState,
	canRunAction,
	idleAction,
	RunAction,
	settledAction,
	startedAction,
} from '@/minimalist/lib/use-action.ui'

import { WiredUserAvatar } from './Avatar.ui'
import { CopyButton } from './CopyButton.ui'
import { Toggle } from './SettingsControls.ui'
import { TextDialog } from './TextDialog.ui'

type AuthUser = ReturnType<typeof useBrowserAuth>['user']

export const QueueHeaderProps = Schema.Struct({ count: Schema.Number, ownerId: Schema.String })
export type QueueHeaderProps = typeof QueueHeaderProps.Type

// The parent shows this as a toast.
export const QueueHeaderEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

export const QueueHeaderMessage = UiSchema.TaggedEnum({
	ChangedUser: { user: opaque<AuthUser>() },
	ChangedBatch: { batch: Schema.Boolean },
	ToggledBatch: { checked: Schema.Boolean },
	FailedSaveBatch: {},
})

// `setBatch` of the hook: the switch moved first, and the Effect moves it back when the save fails.
const SaveBatch = Command.make(
	'app/minimalist/SaveBatchQueueDelivery',
	{ args: { next: Schema.Boolean } },
	({ next }) =>
		setBatchQueueDelivery(next).pipe(
			Effect.match({
				onSuccess: () => Component.noop,
				onFailure: () => QueueHeaderMessage.FailedSaveBatch(),
			}),
		),
)

/**
 * Above the queue: how many wait and, for the session's owner, the batch mode switch. The server reads the
 * owner's setting, so nobody else gets a switch that wouldn't change this session.
 *   QueueHeader(h, { props: { count, ownerId }, onEmit: { RequestedToast: ({ text }) => ... } })
 */
export const QueueHeader = Html.component({
	name: 'QueueHeader',
	props: QueueHeaderProps,
	model: Schema.Struct({ user: opaque<AuthUser>(), batch: Schema.Boolean }),
	message: QueueHeaderMessage,
	events: QueueHeaderEvents,
}).make({
	init: () => ({ user: null, batch: useSettingsStore.getState().preferBatchQueueDelivery }),
	update: {
		ChangedUser: ($, { user }) => $.evolve({ user }),
		ChangedBatch: ($, { batch }) => $.evolve({ batch }),
		ToggledBatch: ($, { checked }) => $.evolve({ batch: checked }).run(SaveBatch.make({ next: checked })),
		FailedSaveBatch: ($) => $.emit(QueueHeaderEvents.RequestedToast({ text: batchQueueSaveFailedMessage })),
	},
	subscriptions: () => [
		Subscription.make(
			'auth-user',
			browserAuthStream().pipe(Stream.map((auth) => QueueHeaderMessage.ChangedUser({ user: auth.user }))),
		),
		Subscription.make(
			'batch-queue-delivery',
			batchQueueDeliveryStream().pipe(Stream.map((batch) => QueueHeaderMessage.ChangedBatch({ batch }))),
		),
	],
	view: (h, { user, batch }) => {
		const { count, ownerId } = h.props
		return h.div.class('queue-head').children(
			h.span.class('muted').children(plural(count, 'queued message')),
			user?.id === ownerId
				? h.label
						.class('queue-batch')
						.attrs({
							for: 'queue-batch-mode',
							title: 'When the agent finishes, send every queued message at once instead of one at a time',
						})
						.children(
							'Batch mode',
							Toggle(h, {
								id: 'queue-batch-mode',
								label: 'Batch mode',
								checked: batch,
								onChange: (checked) => QueueHeaderMessage.ToggledBatch({ checked }),
							}),
						)
				: null,
		)
	},
})

const SEND_FAILURE = 'Could not send the queued message. Check the session before retrying.'
const DELETE_FAILURE = 'Could not delete the queued message. Check the queue before retrying.'

export const QueuedMessageProps = Schema.Struct({
	sessionId: Schema.String,
	message: Schema.Struct({
		id: Schema.String,
		content: Schema.String,
		user_id: Schema.optional(Schema.NullOr(Schema.String)),
	}),
	disabled: Schema.Boolean,
	multiplayer: Schema.optional(Schema.Boolean),
})
export type QueuedMessageProps = typeof QueuedMessageProps.Type

// The parent shows this as a toast.
export const QueuedMessageEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

export const QueuedMessageMessage = UiSchema.TaggedEnum({
	ClickedSendNow: {},
	ClickedEdit: {},
	ClickedDelete: {},
	RequestedCloseEditor: {},
	RequestedToastCopy: { text: Schema.String },
	SettledAction: { ok: Schema.Boolean, failure: Schema.String },
})

type QueuedUpdate = Component.Update<
	{ readonly action: ActionState; readonly editing: boolean },
	typeof QueuedMessageMessage.Type,
	typeof QueuedMessageEvents.Type,
	QueuedMessageProps
>

// `action.run(call, failure)` with the failure as a toast.
const runQueuedAction = ($: QueuedUpdate, call: () => Promise<unknown>, failure: string) =>
	canRunAction($.model.action)
		? $.evolve({ action: startedAction }).run(
				RunAction.make({ action: call }).pipe(
					Command.map((ok) => QueuedMessageMessage.SettledAction({ ok, failure })),
				),
			)
		: $.model

/**
 * One message waiting for the agent to finish: send it now, edit, copy or delete it. A failure comes back as
 * `RequestedToast`.
 *   QueuedMessage(h, { key: message.id, props: { sessionId, message, disabled }, onEmit: { RequestedToast: ... } })
 */
export const QueuedMessage = Html.component({
	name: 'QueuedMessage',
	props: QueuedMessageProps,
	model: Schema.Struct({ action: ActionState, editing: Schema.Boolean }),
	message: QueuedMessageMessage,
	events: QueuedMessageEvents,
}).make({
	init: () => ({ action: idleAction, editing: false }),
	update: {
		ClickedSendNow: ($) => {
			const input = { sessionId: $.props.sessionId, queuedMessageId: $.props.message.id }
			return runQueuedAction($, () => readApi().client.sessions.queuedMessages.sendNow(input), SEND_FAILURE)
		},
		ClickedEdit: ($) => $.evolve({ editing: true }),
		ClickedDelete: ($) => {
			const input = { sessionId: $.props.sessionId, queuedMessageId: $.props.message.id }
			return runQueuedAction($, () => readApi().client.sessions.queuedMessages.delete(input), DELETE_FAILURE)
		},
		RequestedCloseEditor: ($) => $.evolve({ editing: false }),
		RequestedToastCopy: ($, { text }) => $.emit(QueuedMessageEvents.RequestedToast({ text })),
		SettledAction: ($, { ok, failure }) => {
			const next = $.evolve({ action: settledAction('toast', ok, failure) })
			return ok ? next : next.emit(QueuedMessageEvents.RequestedToast({ text: failure }))
		},
	},
	view: (h, { action, editing }) => {
		const { sessionId, message, disabled, multiplayer = false } = h.props
		// The wrapper is `display: contents`: React drew the row and its dialog as siblings, and a component's view is one node.
		return h.div.style({ display: 'contents' }).children(
			h.div.class('queued').children(
				multiplayer && message.user_id
					? WiredUserAvatar(h, { props: { userId: message.user_id, size: 18 } })
					: null,
				h.span.class('t').attrs({ title: message.content }).children(message.content),
				h.button
					.attrs({ type: 'button', title: 'Send now', 'aria-label': 'Send now' })
					.class('iconbtn')
					.disabled(disabled || action.pending)
					.on('click', QueuedMessageMessage.ClickedSendNow())
					.children(Icon(h, 'Send', Send, { class: 'i sm', strokeWidth: 1.6 })),
				h.button
					.attrs({ type: 'button', title: 'Edit', 'aria-label': 'Edit queued message' })
					.class('iconbtn')
					.disabled(action.pending)
					.on('click', QueuedMessageMessage.ClickedEdit())
					.children(Icon(h, 'Pencil', Pencil, { class: 'i sm', strokeWidth: 1.6 })),
				CopyButton(h, {
					props: { className: 'iconbtn', label: 'Copy queued message', text: () => message.content },
					onEmit: { RequestedToast: ({ text }) => QueuedMessageMessage.RequestedToastCopy({ text }) },
				}),
				h.button
					.attrs({ type: 'button', title: 'Delete', 'aria-label': 'Delete queued message' })
					.class('iconbtn')
					.disabled(action.pending)
					.on('click', QueuedMessageMessage.ClickedDelete())
					.children(Icon(h, 'Trash2', Trash2, { class: 'i sm', strokeWidth: 1.6 })),
			),
			editing
				? TextDialog(h, {
						props: {
							title: 'Edit queued message',
							initialValue: message.content,
							multiline: true,
							submitLabel: 'Save message',
							onSave: (text) =>
								readApi().client.sessions.queuedMessages.update({
									sessionId,
									queuedMessageId: message.id,
									text,
								}),
						},
						onEmit: { RequestedClose: () => QueuedMessageMessage.RequestedCloseEditor() },
					})
				: null,
		)
	},
})
