import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'
import { ChevronDown } from 'lucide'

import { useExpansionStore } from '@/hooks/stores/expansionStore'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { COMPACTED_HISTORY_PAGE_SIZE } from '@/utils/compacted-history'

export const CompactedHistoryRowProps = Schema.Struct({
	/** Expansion/focus id (`compacted-<boundary event id>`). */
	id: Schema.String,
	eventCount: Schema.Number,
	/** Newest folded events currently rendered below the header. */
	revealedCount: Schema.Number,
	isExpanded: Schema.Boolean,
})

const CompactedHistoryRowMessage = UiSchema.TaggedEnum({
	ChangedFocusedEvent: { isFocused: Schema.Boolean },
	ChangedEditorFocus: { isEditorFocused: Schema.Boolean },
	ClickedToggle: {},
	ClickedShowOlder: {},
	ClickedShowAll: {},
	EnteredRow: {},
	LeftRow: {},
})

const ToggleCompaction = Command.make(
	'app/conversation-stream/ToggleCompaction',
	{ args: { id: Schema.String } },
	({ id }) => Effect.sync(() => useExpansionStore.getState().toggleCompaction(id)).pipe(Effect.as(Component.noop)),
)

const RevealCompactedEvents = Command.make(
	'app/conversation-stream/RevealCompactedEvents',
	{ args: { id: Schema.String, count: Schema.Number } },
	({ id, count }) =>
		Effect.sync(() => useExpansionStore.getState().setCompactionRevealCount(id, count)).pipe(
			Effect.as(Component.noop),
		),
)

// While keyboard navigation owns focus, rows shifting under a stationary cursor must not steal or clear it.
const FocusCompactedRow = Command.make(
	'app/conversation-stream/FocusCompactedRow',
	{ args: { id: Schema.String } },
	({ id }) =>
		Effect.sync(() => {
			if (useFocusStore.getState().focusSource === 'keyboard') {
				return
			}
			useFocusStore.getState().setFocusedEventId(id, 'mouse')
		}).pipe(Effect.as(Component.noop)),
)

const UnfocusCompactedRow = Command.make('app/conversation-stream/UnfocusCompactedRow', { args: {} }, () =>
	Effect.sync(() => {
		if (useFocusStore.getState().focusSource === 'keyboard') {
			return
		}
		useFocusStore.getState().clearFocus()
	}).pipe(Effect.as(Component.noop)),
)

/**
 * Collapsed header standing in for the events a context compaction summarized
 * away. Expanding (click or h/l) reveals the newest page of them below it, up to
 * the boundary row; older events stay truncated until "Show older" is pressed.
 *
 * Draw it as `CompactedHistoryRow(h, { props: { id, eventCount, revealedCount, isExpanded } })`. It reads the focus and
 * expansion stores itself and writes them on click and hover.
 */
export const CompactedHistoryRow = Html.component({
	name: 'CompactedHistoryRow',
	props: CompactedHistoryRowProps,
	model: Schema.Struct({ isFocused: Schema.Boolean, isEditorFocused: Schema.Boolean }),
	message: CompactedHistoryRowMessage,
}).make({
	init: ($) => ({
		isFocused: useFocusStore.getState().focusedEventId === $.props.id,
		isEditorFocused: useFocusStore.getState().isEditorFocused,
	}),
	update: {
		ChangedFocusedEvent: ($, { isFocused }) => $.evolve({ isFocused }),
		ChangedEditorFocus: ($, { isEditorFocused }) => $.evolve({ isEditorFocused }),
		ClickedToggle: ($) => $.run(ToggleCompaction.make({ id: $.props.id })),
		ClickedShowOlder: ($) =>
			$.run(
				RevealCompactedEvents.make({
					id: $.props.id,
					count: $.props.revealedCount + COMPACTED_HISTORY_PAGE_SIZE,
				}),
			),
		ClickedShowAll: ($) => $.run(RevealCompactedEvents.make({ id: $.props.id, count: $.props.eventCount })),
		EnteredRow: ($) => $.run(FocusCompactedRow.make({ id: $.props.id })),
		LeftRow: ($) => $.run(UnfocusCompactedRow.make({})),
	},
	subscriptions: ({ props }) => [
		Subscription.make('focused-event', [props.id], ([id]) =>
			zustandStream(useFocusStore, (state) => state.focusedEventId === id).pipe(
				Stream.map((isFocused) => CompactedHistoryRowMessage.ChangedFocusedEvent({ isFocused })),
			),
		),
		Subscription.make(
			'editor-focus',
			zustandStream(useFocusStore, (state) => state.isEditorFocused).pipe(
				Stream.map((isEditorFocused) => CompactedHistoryRowMessage.ChangedEditorFocus({ isEditorFocused })),
			),
		),
	],
	view: (h, model) => {
		const { id, eventCount, revealedCount, isExpanded } = h.props
		const isTruncated = isExpanded && revealedCount < eventCount
		const nextPageSize = Math.min(COMPACTED_HISTORY_PAGE_SIZE, eventCount - revealedCount)

		return h.div
			.class(
				cn(
					'group border-l-2 px-4 py-3 transition-colors duration-200',
					model.isFocused
						? cn(
								'bg-accent/5',
								model.isEditorFocused ? 'border-l-transparent' : 'border-l-[var(--terminal-accent)]',
							)
						: 'border-l-transparent hover:bg-muted/10',
				),
			)
			.attr('data-event-id', id)
			.on('mouseenter', CompactedHistoryRowMessage.EnteredRow())
			.on('mouseleave', CompactedHistoryRowMessage.LeftRow())
			.children(
				h.button
					.attr('type', 'button')
					.attr('aria-expanded', String(isExpanded))
					.on('click', CompactedHistoryRowMessage.ClickedToggle())
					.class(
						'flex w-full cursor-pointer items-center gap-2 text-left text-xs uppercase tracking-wider text-muted-foreground',
					)
					.children(
						Icon(h, 'ChevronDown', ChevronDown, {
							class: cn('h-3 w-3 transition-transform', !isExpanded && '-rotate-90'),
						}),
						h.span.children(
							h.span.class('normal-case').children(eventCount.toLocaleString()),
							' ',
							eventCount === 1 ? 'event' : 'events',
							' compacted',
						),
						isTruncated
							? h.span
									.class('text-muted-foreground/60 normal-case tracking-normal')
									.children('· showing last ', revealedCount.toLocaleString())
							: null,
					),
				isTruncated
					? h.div
							.class('flex items-center gap-3 pl-5 pt-1 text-xs')
							.children(
								h.button
									.attr('type', 'button')
									.class('text-[var(--terminal-accent)] hover:underline')
									.on('click', CompactedHistoryRowMessage.ClickedShowOlder())
									.children('Show ', nextPageSize.toLocaleString(), ' older'),
								h.button
									.attr('type', 'button')
									.class('text-muted-foreground hover:underline')
									.on('click', CompactedHistoryRowMessage.ClickedShowAll())
									.children('Show all'),
							)
					: null,
			)
	},
})
