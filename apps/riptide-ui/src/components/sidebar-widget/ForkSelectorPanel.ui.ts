import { Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'
import { Bot, User, X } from 'lucide'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

export interface ForkableMessage {
	id: string
	role: 'user' | 'assistant'
	content: string | null
	createdAt: Date
}

export const ForkSelectorPanelProps = Schema.Struct({
	events: opaque<ForkableMessage[]>(),
	selectedEventId: Schema.NullOr(Schema.String),
	// ID of the first user message — cannot be forked from
	firstUserMessageId: Schema.NullOr(Schema.String),
})

export const ForkSelectorPanelEvents = UiSchema.TaggedEnum({
	RequestedSelectEvent: { eventId: Schema.String },
	RequestedCancel: {},
	// Enter on a selected message: the parent focuses the prompt box
	RequestedConfirmSelection: {},
})

const ForkSelectorPanelMessage = UiSchema.TaggedEnum({
	PressedNextHotkey: {},
	PressedPreviousHotkey: {},
	PressedEscapeHotkey: {},
	PressedEnterHotkey: {},
	ClickedEvent: { eventId: Schema.String },
	ClickedCancel: {},
})

// Auto-scroll the selected message into view
const ScrollSelectedEventIntoView = Mount.make(
	'ScrollSelectedEventIntoView',
	{ args: { selectedEventId: Schema.NullOr(Schema.String) } },
	(node: HTMLElement, _args, changes) =>
		Effect.gen(function* () {
			yield* Stream.runForEach(changes, ({ selectedEventId }) =>
				Effect.sync(() => {
					if (selectedEventId === null) {
						return
					}
					node.querySelector(`[data-fork-event-id="${selectedEventId}"]`)?.scrollIntoView({
						behavior: 'smooth',
						block: 'nearest',
					})
				}),
			)
			return Component.noop
		}),
)

const truncate = (text: string | null, maxLen = 80) => {
	if (!text) {
		return '(empty message)'
	}
	return text.length > maxLen ? `${text.slice(0, maxLen)}...` : text
}

// Only user messages take part in keyboard navigation (excluding the first user message)
const selectableEvents = (events: ForkableMessage[], firstUserMessageId: string | null) =>
	events.filter((e) => e.role === 'user' && e.id !== firstUserMessageId)

const SCOPES = [HOTKEY_SCOPES.FORK_SELECTOR]

export const ForkSelectorPanel = Html.component({
	name: 'ForkSelectorPanel',
	props: ForkSelectorPanelProps,
	model: Schema.Struct({}),
	message: ForkSelectorPanelMessage,
	events: ForkSelectorPanelEvents,
}).make({
	init: () => ({}),
	update: {
		// j / ArrowDown: select next user message
		PressedNextHotkey: ($) => {
			const selectable = selectableEvents($.props.events, $.props.firstUserMessageId)
			if (selectable.length === 0) {
				return $.model
			}
			const selectedIndex = selectable.findIndex((event) => event.id === $.props.selectedEventId)
			const next = selectable[selectedIndex >= selectable.length - 1 ? 0 : selectedIndex + 1]
			return next === undefined
				? $.model
				: $.emit(ForkSelectorPanelEvents.RequestedSelectEvent({ eventId: next.id }))
		},
		// k / ArrowUp: select previous user message
		PressedPreviousHotkey: ($) => {
			const selectable = selectableEvents($.props.events, $.props.firstUserMessageId)
			if (selectable.length === 0) {
				return $.model
			}
			const selectedIndex = selectable.findIndex((event) => event.id === $.props.selectedEventId)
			const previous = selectable[selectedIndex <= 0 ? selectable.length - 1 : selectedIndex - 1]
			return previous === undefined
				? $.model
				: $.emit(ForkSelectorPanelEvents.RequestedSelectEvent({ eventId: previous.id }))
		},
		PressedEscapeHotkey: ($) => $.emit(ForkSelectorPanelEvents.RequestedCancel()),
		// Enter: confirm selection and focus the prompt box
		PressedEnterHotkey: ($) =>
			$.props.selectedEventId === null ? $.model : $.emit(ForkSelectorPanelEvents.RequestedConfirmSelection()),
		ClickedEvent: ($, { eventId }) => $.emit(ForkSelectorPanelEvents.RequestedSelectEvent({ eventId })),
		ClickedCancel: ($) => $.emit(ForkSelectorPanelEvents.RequestedCancel()),
	},
	subscriptions: () => [
		Subscription.make(
			'fork-selector-scope',
			hotkeyScopeStream({
				scope: HOTKEY_SCOPES.FORK_SELECTOR,
				rootScopeDisabled: true,
				componentName: 'ForkSelectorPanel',
			}),
		),
		Subscription.make(
			'next',
			hotkeyStream('j,down', { scopes: SCOPES, preventDefault: true }).pipe(
				Stream.map(() => ForkSelectorPanelMessage.PressedNextHotkey()),
			),
		),
		Subscription.make(
			'previous',
			hotkeyStream('k,up', { scopes: SCOPES, preventDefault: true }).pipe(
				Stream.map(() => ForkSelectorPanelMessage.PressedPreviousHotkey()),
			),
		),
		// escape: cancel fork (enableOnFormTags so it works from the textarea)
		Subscription.make(
			'escape',
			hotkeyStream('escape', { scopes: SCOPES, enableOnFormTags: true, preventDefault: true }).pipe(
				Stream.map(() => ForkSelectorPanelMessage.PressedEscapeHotkey()),
			),
		),
		Subscription.make(
			'enter',
			hotkeyStream('enter', { scopes: SCOPES, preventDefault: true }).pipe(
				Stream.map(() => ForkSelectorPanelMessage.PressedEnterHotkey()),
			),
		),
	],
	view: (h) => {
		const { events, selectedEventId, firstUserMessageId } = h.props
		return h.div.class('flex flex-col h-full min-h-0 border border-border').children(
			h.div.class('flex items-center justify-between p-2 border-b border-border/50').children(
				h.span
					.class('text-xs font-medium text-muted-foreground uppercase tracking-wider')
					.children('Select user message to fork from'),
				Button(h, { variant: 'ghost', size: 'sm', class: 'h-5 w-5 p-0' })
					.on('click', () => ForkSelectorPanelMessage.ClickedCancel())
					.children(Icon(h, 'X', X, { class: 'h-3 w-3' })),
			),
			h.div
				.class('flex-1 min-h-0 overflow-y-auto p-2')
				.onMount(ScrollSelectedEventIntoView({ selectedEventId }))
				.children(
					events.map((event) => {
						const isUser = event.role === 'user'
						const isFirstUser = event.id === firstUserMessageId
						const isSelectable = isUser && !isFirstUser
						const isSelected = event.id === selectedEventId
						return h.div
							.key(event.id)
							.attr('data-fork-event-id', event.id)
							.class(
								cn(
									'px-2 py-1.5 rounded-sm text-xs cursor-default transition-colors border-l-2',
									isSelectable ? 'border-l-[var(--terminal-accent)]' : 'border-l-muted-foreground/20',
									isSelectable && 'cursor-pointer hover:bg-accent/10',
									isSelectable && isSelected && 'bg-accent/20 ring-1 ring-inset ring-accent',
									!isSelectable && 'opacity-50 pointer-events-none',
								),
							)
							.on('click', () =>
								isSelectable ? ForkSelectorPanelMessage.ClickedEvent({ eventId: event.id }) : undefined,
							)
							.children(
								h.div
									.class('flex items-center gap-1.5')
									.children(
										isUser
											? Icon(h, 'User', User, { class: 'h-3 w-3 shrink-0 text-muted-foreground' })
											: Icon(h, 'Bot', Bot, { class: 'h-3 w-3 shrink-0 text-muted-foreground' }),
										h.span.class('truncate flex-1').children(truncate(event.content)),
									),
							)
					}),
				),
		)
	},
})
