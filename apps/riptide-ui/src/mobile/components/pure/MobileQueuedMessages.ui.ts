import { UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '@humanlayer/ui/components/avatar.ui'
import type { ConversationSender } from '@humanlayer/ui/components/conversation-stream'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema } from 'effect'
import { ChevronDown, Clock3, Send, X } from 'lucide'

export interface MobileQueuedMessage {
	id: string
	content: string
	sender?: ConversationSender
	showSenderName?: boolean
}

const MobileQueuedMessageSchema = Schema.Struct({
	id: Schema.String,
	content: Schema.String,
	sender: Schema.optional(
		Schema.Struct({
			displayName: Schema.String,
			initials: Schema.String,
			profilePictureUrl: Schema.optional(Schema.String),
		}),
	),
	showSenderName: Schema.optional(Schema.Boolean),
})

// `canSendNow` and `canRemove` stand for the React file's optional `onSendNow` and `onRemove`: each shows its button only when set.
export const MobileQueuedMessagesProps = Schema.Struct({
	messages: Schema.Array(MobileQueuedMessageSchema),
	canSendNow: Schema.optional(Schema.Boolean),
	canRemove: Schema.optional(Schema.Boolean),
})

export const MobileQueuedMessagesEvents = UiSchema.TaggedEnum({
	RequestedSendNow: { id: Schema.String },
	RequestedRemove: { id: Schema.String },
})

const MobileQueuedMessagesMessage = UiSchema.TaggedEnum({
	ClickedToggle: {},
	ClickedSendNow: { id: Schema.String },
	ClickedRemove: { id: Schema.String },
})

const ACTION_BUTTON_CLASS =
	"relative -my-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-none text-muted-foreground hover:text-foreground after:absolute after:-inset-1.5 after:content-['']"

// Compact mobile display of messages queued while the session is running, with send-now and remove actions.
export const MobileQueuedMessages = Html.component({
	name: 'MobileQueuedMessages',
	props: MobileQueuedMessagesProps,
	model: Schema.Struct({ isOpen: Schema.Boolean }),
	message: MobileQueuedMessagesMessage,
	events: MobileQueuedMessagesEvents,
}).make({
	init: () => ({ isOpen: true }),
	update: {
		ClickedToggle: ($) => $.evolve({ isOpen: (isOpen) => !isOpen }),
		ClickedSendNow: ($, { id }) => $.emit(MobileQueuedMessagesEvents.RequestedSendNow({ id })),
		ClickedRemove: ($, { id }) => $.emit(MobileQueuedMessagesEvents.RequestedRemove({ id })),
	},
	view: (h, model) => {
		const { messages, canSendNow, canRemove } = h.props
		if (messages.length === 0) {
			return View.text('')
		}
		return h.div.class('shrink-0 border-t border-border bg-background').children(
			h.button
				.attr('type', 'button')
				.on('click', () => MobileQueuedMessagesMessage.ClickedToggle())
				.class(
					cn(
						'flex w-full items-center gap-1.5 px-4 min-h-[40px]',
						'text-[10px] uppercase tracking-[0.18em] text-muted-foreground',
						'hover:text-foreground transition-colors',
					),
				)
				.children(
					Icon(h, 'Clock3', Clock3, { class: 'h-3 w-3 shrink-0 text-[var(--terminal-warning)]' }),
					h.span.children(`${messages.length} Queued Message${messages.length === 1 ? '' : 's'}`),
					Icon(h, 'ChevronDown', ChevronDown, {
						class: cn('ml-auto h-3.5 w-3.5 shrink-0 transition-transform', !model.isOpen && '-rotate-90'),
					}),
				),
			model.isOpen &&
				h.div.class('max-h-[132px] overflow-y-auto overscroll-contain pb-2').children(
					messages.map((msg) =>
						h.div
							.key(msg.id)
							.class('flex items-start gap-2 px-4 py-1.5')
							.children(
								msg.sender
									? Avatar(h, {
											key: msg.id,
											props: { src: msg.sender.profilePictureUrl },
											view: (avatar) =>
												AvatarRoot(h, avatar, { class: 'h-5 w-5 shrink-0' })
													.attr('title', msg.sender?.displayName)
													.children(
														AvatarImage(h, avatar, { alt: msg.sender?.displayName }),
														AvatarFallback(h, avatar, { class: 'text-[9px]' })?.children(
															msg.sender?.initials,
														),
													),
										})
									: Icon(h, 'Clock3', Clock3, {
											class: 'mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground',
										}),
								h.div
									.class('min-w-0 flex-1')
									.children(
										msg.showSenderName &&
											msg.sender &&
											h.div
												.class('text-[10px] font-medium text-muted-foreground')
												.children(msg.sender.displayName),
										h.p
											.class(
												'whitespace-pre-wrap break-words text-xs text-muted-foreground line-clamp-2',
											)
											.children(msg.content),
									),
								canSendNow &&
									h.button
										.attrs({
											type: 'button',
											'aria-label': 'Interrupt and send now',
											title: 'Interrupt & send now',
										})
										.class(ACTION_BUTTON_CLASS)
										.on('click', () => MobileQueuedMessagesMessage.ClickedSendNow({ id: msg.id }))
										.children(Icon(h, 'Send', Send, { class: 'h-3.5 w-3.5' })),
								canRemove &&
									h.button
										.attrs({
											type: 'button',
											'aria-label': 'Remove from queue',
											title: 'Remove from queue',
										})
										.class(ACTION_BUTTON_CLASS)
										.on('click', () => MobileQueuedMessagesMessage.ClickedRemove({ id: msg.id }))
										.children(Icon(h, 'X', X, { class: 'h-3.5 w-3.5' })),
							),
					),
				),
		)
	},
})
