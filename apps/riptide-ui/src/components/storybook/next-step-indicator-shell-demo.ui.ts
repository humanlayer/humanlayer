import { Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Card } from '@humanlayer/ui/components/card.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { elementScroll, observeElementOffset, observeElementRect, Virtualizer } from '@tanstack/virtual-core'
import { Effect, Queue, Schema, Stream } from 'effect'

import { NEXT_STEP_INDICATOR_CLEARANCE_PX } from '@/components/NextStepIndicator'
import { NextStepIndicator } from '@/components/NextStepIndicator.ui'
import { eventInViewportStream } from '@/hooks/useEventInViewport.ui'

const DEFAULT_ROW_COUNT = 40

// The two refs the demo's `useRef`s were, which `NextStepIndicator` reads.
interface Refs {
	readonly virtualizer: { current: Virtualizer<HTMLDivElement, Element> | null }
	readonly parent: { current: HTMLDivElement | null }
}

const VirtualRow = Schema.Struct({ index: Schema.Number, key: Schema.String, start: Schema.Number })

const VirtualSnapshot = Schema.Struct({ rows: Schema.Array(VirtualRow), totalSize: Schema.Number })

const snapshotOf = (virtualizer: Virtualizer<HTMLDivElement, Element>): typeof VirtualSnapshot.Type => ({
	rows: virtualizer.getVirtualItems().map((row) => ({ index: row.index, key: String(row.key), start: row.start })),
	totalSize: virtualizer.getTotalSize(),
})

// `useVirtualizer`: a vanilla virtualizer on the scroll container, with the options the demo gave it. Its changes (scroll,
// resize, a measured row) arrive as snapshots; a change of `count` or `paddingEnd` is applied as React's `setOptions` was.
const TrackVirtualizer = Mount.makeStream(
	'TrackVirtualizer',
	{ args: { count: Schema.Number, paddingEnd: Schema.Number, refs: opaque<Refs>() } },
	(node: HTMLDivElement, _args, changes) =>
		Stream.callback<typeof VirtualSnapshot.Type>(
			Effect.fnUntraced(function* (queue) {
				let created:
					| {
							readonly instance: Virtualizer<HTMLDivElement, Element>
							readonly refs: Refs
							readonly stop: () => void
					  }
					| undefined
				const options = (next: { readonly count: number; readonly paddingEnd: number }) => ({
					count: next.count,
					getScrollElement: () => node,
					estimateSize: () => 100,
					paddingEnd: next.paddingEnd,
					getItemKey: (index: number) => `event-${index}`,
					overscan: 5,
					scrollToFn: elementScroll,
					observeElementRect,
					observeElementOffset,
					onChange: (instance: Virtualizer<HTMLDivElement, Element>) => {
						Queue.offerUnsafe(queue, snapshotOf(instance))
					},
				})
				yield* Effect.addFinalizer(() =>
					Effect.sync(() => {
						if (created) {
							created.stop()
							created.refs.virtualizer.current = null
							created.refs.parent.current = null
						}
					}),
				)
				yield* Stream.runForEach(changes, (next) =>
					Effect.sync(() => {
						if (created === undefined) {
							const instance = new Virtualizer<HTMLDivElement, Element>(options(next))
							created = { instance, refs: next.refs, stop: instance._didMount() }
							next.refs.virtualizer.current = instance
							next.refs.parent.current = node
						} else {
							created.instance.setOptions(options(next))
						}
						created.instance._willUpdate()
						Queue.offerUnsafe(queue, snapshotOf(created.instance))
					}),
				).pipe(Effect.forkScoped)
			}),
		),
)

// `ref={virtualizer.measureElement}` on a row: it reads `data-index` and watches the row's size.
const MeasureRow = Mount.make('MeasureRow', { args: { refs: opaque<Refs>() } }, (node: HTMLDivElement, { refs }) =>
	Effect.acquireRelease(
		Effect.sync(() => {
			refs.virtualizer.current?.measureElement(node)
		}),
		() =>
			Effect.sync(() => {
				queueMicrotask(() => refs.virtualizer.current?.measureElement(null))
			}),
	).pipe(Effect.as(Component.noop)),
)

export const NextStepIndicatorShellDemoProps = Schema.Struct({
	/** IDs of the fixture rows that are "next-step events": the last one drives indicator visibility. */
	nextStepEventIds: Schema.Array(Schema.String),
	/** Mirrors the dismissed-id selector behavior. */
	dismissedEventId: Schema.NullOr(Schema.String),
	isReadyForInput: Schema.Boolean,
	/** Number of fixture rows to render. */
	rowCount: Schema.optional(Schema.Number),
})

const NextStepIndicatorShellDemoMessage = UiSchema.TaggedEnum({
	ChangedInViewport: { inViewport: Schema.Boolean },
	ChangedVirtualRows: { snapshot: VirtualSnapshot },
})

// ShellDemo: hosts the real <NextStepIndicator /> over a virtualizer with paddingEnd driven by the same visibility rule
// used in production (`useNextStepIndicatorVisible`). Lets a reviewer confirm that the bottom-most fixture row is fully
// readable above the floating bar when the indicator is visible.
export const NextStepIndicatorShellDemo = Html.component({
	name: 'NextStepIndicatorShellDemo',
	props: NextStepIndicatorShellDemoProps,
	model: Schema.Struct({
		inViewport: Schema.Boolean,
		snapshot: VirtualSnapshot,
		refs: opaque<Refs>(),
	}),
	message: NextStepIndicatorShellDemoMessage,
}).make({
	init: () => ({
		inViewport: false,
		snapshot: { rows: [], totalSize: 0 },
		refs: { virtualizer: { current: null }, parent: { current: null } },
	}),
	update: {
		ChangedInViewport: ($, { inViewport }) => $.evolve({ inViewport }),
		ChangedVirtualRows: ($, { snapshot }) => $.evolve({ snapshot }),
	},
	subscriptions: ({ model, props }) => [
		// The refs are read when the stream starts; they are stable, so the last next-step id is the only dependency.
		Subscription.make('event-in-viewport', [props.nextStepEventIds.at(-1) ?? null], ([eventId]) =>
			eventInViewportStream(model.refs.virtualizer, model.refs.parent, eventId).pipe(
				Stream.map((inViewport) => NextStepIndicatorShellDemoMessage.ChangedInViewport({ inViewport })),
			),
		),
	],
	view: (h, model) => {
		const { nextStepEventIds, dismissedEventId, isReadyForInput } = h.props
		const rowCount = h.props.rowCount ?? DEFAULT_ROW_COUNT
		const lastNextStepId = nextStepEventIds.at(-1) ?? null
		const isDismissed = !!lastNextStepId && dismissedEventId === lastNextStepId
		const visible = !!lastNextStepId && isReadyForInput && !isDismissed && !model.inViewport

		return Card(h, { class: 'relative h-[600px] flex flex-col gap-0! pb-2' }).children(
			h.div
				.class('overflow-y-auto flex-1 px-3')
				.onMount(
					TrackVirtualizer({
						count: rowCount,
						paddingEnd: visible ? NEXT_STEP_INDICATOR_CLEARANCE_PX : 0,
						refs: model.refs,
					}).pipe(
						Mount.map((snapshot) => NextStepIndicatorShellDemoMessage.ChangedVirtualRows({ snapshot })),
					),
				)
				.children(
					h.div.style({ height: `${model.snapshot.totalSize}px`, position: 'relative' }).children(
						model.snapshot.rows.map((row) =>
							h.div
								.key(row.key)
								.attr('data-index', String(row.index))
								.style({
									position: 'absolute',
									top: '0',
									left: '0',
									width: '100%',
									transform: `translateY(${row.start}px)`,
								})
								.onMount(MeasureRow({ refs: model.refs }))
								.children(
									h.div
										.class('p-4 border-b border-border/40 font-mono text-sm')
										.children(
											h.div
												.class('text-xs text-muted-foreground uppercase')
												.children(`event-${row.index}`),
											h.div.children(
												`Fixture conversation row ${row.index + 1} of ${rowCount}. The bottom-most row must remain fully readable when the floating NextStepIndicator is visible.`,
											),
										),
								),
						),
					),
				),
			NextStepIndicator(h, {
				props: {
					nextStepEventIds,
					dismissedEventId,
					isRunning: false,
					isReadyForInput,
					virtualizerRef: model.refs.virtualizer,
					parentRef: model.refs.parent,
				},
				onEmit: { Clicked: () => undefined },
			}),
		)
	},
})
