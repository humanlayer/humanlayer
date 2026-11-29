import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ContextCompactionPayload } from '@humanlayer/ui/components/conversation-stream'
import { ContextCompactionRow } from '@humanlayer/ui/components/conversation-stream/context-compaction-row.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { useExpansionStore } from '@/hooks/stores/expansionStore'
import { useFocusStore } from '@/hooks/stores/focusStore'

export const WiredContextCompactionRowProps = Schema.Struct({
	eventId: Schema.String,
	payload: opaque<ContextCompactionPayload>(),
	isFocused: Schema.Boolean,
	// The persisted summary of this boundary (`conversation.compactionSummaries.get(eventId)`); the row expands when given.
	summary: Schema.optional(Schema.String),
	// Read when a pointer enters or leaves the row, not while drawing.
	shouldIgnoreMouseEvent: opaque<() => boolean>(),
})

// `onFocusChange(eventId, 'mouse')` is `EnteredPointer({ eventId })` and `onFocusChange(null, 'mouse')` is `LeftPointer()`,
// both sent after `shouldIgnoreMouseEvent` said no.
export const WiredContextCompactionRowEvents = UiSchema.TaggedEnum({
	EnteredPointer: { eventId: Schema.String },
	LeftPointer: {},
})

const WiredContextCompactionRowMessage = UiSchema.TaggedEnum({
	ChangedEditorFocus: { isEditorFocused: Schema.Boolean },
	ChangedSummaryExpanded: { isSummaryExpanded: Schema.Boolean },
	ClickedSummary: {},
	EnteredRow: {},
	LeftRow: {},
	CompletedGatePointer: { entered: Schema.Boolean, ignored: Schema.Boolean },
})

const ToggleCompactionSummary = Command.make(
	'app/conversation-stream/ToggleCompactionSummary',
	{ args: { eventId: Schema.String } },
	({ eventId }) =>
		Effect.sync(() => useExpansionStore.getState().toggleCompaction(eventId)).pipe(Effect.as(Component.noop)),
)

// `shouldIgnoreMouseEvent` reads outside state, so it runs in a Command and its answer is the message.
const GateCompactionPointer = Command.make(
	'app/conversation-stream/GateCompactionPointer',
	{ args: { shouldIgnore: opaque<() => boolean>(), entered: Schema.Boolean } },
	({ shouldIgnore, entered }) =>
		Effect.sync(() => WiredContextCompactionRowMessage.CompletedGatePointer({ entered, ignored: shouldIgnore() })),
)

/**
 * Compaction boundary row wired to its persisted summary and the shared focus/expansion stores.
 *
 * Draw it as `WiredContextCompactionRow(h, { props: { eventId, payload, isFocused, summary, shouldIgnoreMouseEvent },
 * onEmit: { EnteredPointer: ({ eventId }) => msg, LeftPointer: () => msg } })`.
 */
export const WiredContextCompactionRow = Html.component({
	name: 'WiredContextCompactionRow',
	props: WiredContextCompactionRowProps,
	model: Schema.Struct({ isEditorFocused: Schema.Boolean, isSummaryExpanded: Schema.Boolean }),
	message: WiredContextCompactionRowMessage,
	events: WiredContextCompactionRowEvents,
}).make({
	init: ($) => ({
		isEditorFocused: useFocusStore.getState().isEditorFocused,
		isSummaryExpanded: useExpansionStore.getState().expandedCompactions.has($.props.eventId),
	}),
	update: {
		ChangedEditorFocus: ($, { isEditorFocused }) => $.evolve({ isEditorFocused }),
		ChangedSummaryExpanded: ($, { isSummaryExpanded }) => $.evolve({ isSummaryExpanded }),
		ClickedSummary: ($) => $.run(ToggleCompactionSummary.make({ eventId: $.props.eventId })),
		EnteredRow: ($) =>
			$.run(GateCompactionPointer.make({ shouldIgnore: $.props.shouldIgnoreMouseEvent, entered: true })),
		LeftRow: ($) =>
			$.run(GateCompactionPointer.make({ shouldIgnore: $.props.shouldIgnoreMouseEvent, entered: false })),
		CompletedGatePointer: ($, { entered, ignored }) => {
			if (ignored) {
				return $.model
			}
			return entered
				? $.emit(WiredContextCompactionRowEvents.EnteredPointer({ eventId: $.props.eventId }))
				: $.emit(WiredContextCompactionRowEvents.LeftPointer())
		},
	},
	subscriptions: ({ props }) => [
		Subscription.make(
			'editor-focus',
			zustandStream(useFocusStore, (state) => state.isEditorFocused).pipe(
				Stream.map((isEditorFocused) =>
					WiredContextCompactionRowMessage.ChangedEditorFocus({ isEditorFocused }),
				),
			),
		),
		Subscription.make('summary-expanded', [props.eventId], ([eventId]) =>
			zustandStream(useExpansionStore, (state) => state.expandedCompactions.has(eventId)).pipe(
				Stream.map((isSummaryExpanded) =>
					WiredContextCompactionRowMessage.ChangedSummaryExpanded({ isSummaryExpanded }),
				),
			),
		),
	],
	view: (h, model) => {
		const { eventId, payload, isFocused, summary } = h.props
		return ContextCompactionRow(h, {
			eventId,
			payload,
			isFocused,
			isEditorFocused: model.isEditorFocused,
			summary,
			isSummaryExpanded: model.isSummaryExpanded,
			onToggleSummary: summary === undefined ? undefined : WiredContextCompactionRowMessage.ClickedSummary(),
			onMouseEnter: WiredContextCompactionRowMessage.EnteredRow(),
			onMouseLeave: WiredContextCompactionRowMessage.LeftRow(),
		})
	},
})
