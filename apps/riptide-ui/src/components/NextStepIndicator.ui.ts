import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import type { Virtualizer } from '@tanstack/react-virtual'
import { Schema, Stream } from 'effect'
import { ChevronDown } from 'lucide'

import { eventInViewportStream } from '@/hooks/useEventInViewport.ui'

/**
 * Trailing clearance (in pixels) applied to the conversation virtualizer's
 * paddingEnd when this indicator is visible, so the floating bar does not
 * cover the bottom-most message. Sized for the indicator's ~24-28px visual
 * height with ~12px of breathing room.
 */
export const NEXT_STEP_INDICATOR_CLEARANCE_PX = 40

interface Ref<T> {
	readonly current: T
}

export const NextStepIndicatorProps = Schema.Struct({
	/** Array of event IDs that have next step suggestions. */
	nextStepEventIds: Schema.Array(Schema.String),
	/** Most-recent dismissed event ID (or null). Hide indicator when matches the latest next-step event. */
	dismissedEventId: Schema.NullOr(Schema.String),
	/** Whether the session is currently running. Offsets the bar to avoid LoadingStatusBar. */
	isRunning: Schema.Boolean,
	/** Whether the session is in 'ready_for_input' state. Indicator is hidden otherwise. */
	isReadyForInput: Schema.Boolean,
	/** Optional label suffix; rendered as `Next: <label>`. */
	nextStepLabel: Schema.optional(Schema.String),
	/** Override the display label (e.g., "View: research"). */
	labelOverride: Schema.optional(Schema.String),
	/** Virtualizer ref forwarded from WiredConversationStream. */
	virtualizerRef: opaque<Ref<Virtualizer<HTMLDivElement, Element> | null>>(),
	/** Scroll container ref forwarded from WiredConversationStream. */
	parentRef: opaque<Ref<HTMLDivElement | null>>(),
})

export const NextStepIndicatorEvents = UiSchema.TaggedEnum({
	/** Should scroll to the most-recent next-step row and dismiss. */
	Clicked: {},
})

const NextStepIndicatorMessage = UiSchema.TaggedEnum({
	ChangedInViewport: { inViewport: Schema.Boolean },
	ClickedIndicator: {},
})

/**
 * Floating indicator bar that appears when next step buttons are out of view.
 *
 * Visibility is computed from the virtualizer's virtual items and the scroll
 * container geometry (no DOM querying). This survives row virtualization where
 * the row's DOM element is unmounted once it scrolls outside the overscan window.
 *
 * Place this component inside a relatively-positioned container (e.g., the Card
 * that wraps the ConversationStream).
 */
export const NextStepIndicator = Html.component({
	name: 'NextStepIndicator',
	props: NextStepIndicatorProps,
	model: Schema.Struct({ inViewport: Schema.Boolean }),
	message: NextStepIndicatorMessage,
	events: NextStepIndicatorEvents,
}).make({
	init: () => ({ inViewport: false }),
	update: {
		ChangedInViewport: ($, { inViewport }) => $.evolve({ inViewport }),
		ClickedIndicator: ($) => $.emit(NextStepIndicatorEvents.Clicked()),
	},
	subscriptions: ({ props }) => [
		// The refs are read when the stream starts; they are stable, so the last next-step id is the only dependency.
		Subscription.make('event-in-viewport', [props.nextStepEventIds.at(-1) ?? null], ([eventId]) =>
			eventInViewportStream(props.virtualizerRef, props.parentRef, eventId).pipe(
				Stream.map((inViewport) => NextStepIndicatorMessage.ChangedInViewport({ inViewport })),
			),
		),
	],
	view: (h, model) => {
		const { nextStepEventIds, dismissedEventId, isRunning, isReadyForInput, nextStepLabel, labelOverride } = h.props
		const lastNextStepId = nextStepEventIds.at(-1) ?? null
		const isDismissed = !!lastNextStepId && dismissedEventId === lastNextStepId
		const visible = !!lastNextStepId && isReadyForInput && !isDismissed && !model.inViewport
		const label = labelOverride ?? (nextStepLabel ? `Next: ${nextStepLabel}` : 'Next Step Available')

		return h.div
			.class(
				`absolute ${isRunning ? 'bottom-8' : 'bottom-0'} left-0 right-0 p-2 cursor-pointer transition-[bottom,opacity,transform] duration-300 ease-in-out z-10 ${
					visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-full pointer-events-none'
				}`,
			)
			.on('click', NextStepIndicatorMessage.ClickedIndicator())
			.children(
				h.div
					.class(
						'flex items-center justify-center gap-1 font-mono text-xs uppercase tracking-wider text-[var(--terminal-success)] bg-background/90 py-1 shadow-sm hover:bg-background transition-colors cursor-pointer',
					)
					.children(
						h.span.children(label),
						Icon(h, 'ChevronDown', ChevronDown, { class: 'w-3 h-3 animate-bounce will-change-transform' }),
					),
			)
	},
})
