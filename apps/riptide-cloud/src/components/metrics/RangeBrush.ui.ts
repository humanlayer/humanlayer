import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { addDays, daysBetween } from '@humanlayer/riptide-api-contract/api/metrics/range'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Queue, Schema, Stream } from 'effect'

import { bucketDays, formatBucketLabel } from './clientBuckets'
import { dayAtFraction, formatRangeLength, type MetricsRange, type RangeBounds, rangeFromDrag } from './range'

type DayCost = { readonly date: string; readonly costUsd: number }

export const RangeBrushProps = Schema.Struct({
	class: Schema.optional(Schema.String),
	// Daily spend across the whole strip, never the selection alone.
	days: opaque<ReadonlyArray<DayCost>>(),
	range: opaque<MetricsRange>(),
	bounds: opaque<RangeBounds>(),
	// The day attribution begins; everything before it is hatched and unreachable.
	attributionStartDate: Schema.NullOr(Schema.String),
})

// `onChange(range)`: committed on release of the pointer or of an arrow key, never while moving.
export const RangeBrushEvents = UiSchema.TaggedEnum({ RequestedChangeRange: { range: opaque<MetricsRange>() } })

const RangeBrushMessage = UiSchema.TaggedEnum({
	ChangedGesture: { preview: Schema.NullOr(opaque<MetricsRange>()), dragging: Schema.Boolean },
	CommittedRange: { range: opaque<MetricsRange>() },
})

type BrushReport =
	| { readonly kind: 'gesture'; readonly preview: MetricsRange | null; readonly dragging: boolean }
	| { readonly kind: 'commit'; readonly range: MetricsRange }

type DragState = { readonly anchorDay: string; readonly pointerId: number; moved: boolean } | null

const sameRange = (left: MetricsRange, right: MetricsRange) => left.from === right.from && left.to === right.to

// A drag is one gesture from press to release: the day under the press is the anchor and the day under the pointer is the
// other edge, so dragging past the other end inverts the selection. The range is committed on release, not on move: every
// range change refetches the whole page. The keyboard follows the same rule (keydown moves the preview, keyup commits it).
// Pointer capture, the live preview and the key handlers all need the track element, so they are one mount that reports the
// preview and the commits.
export const TrackBrush = Mount.makeStream(
	'cloud/metrics/TrackBrush',
	{
		args: {
			earliest: Schema.String,
			latest: Schema.String,
			range: opaque<MetricsRange>(),
			bounds: opaque<RangeBounds>(),
		},
	},
	(track: HTMLElement, args, changes) =>
		Stream.callback<BrushReport>(
			Effect.fnUntraced(function* (queue) {
				let current = args
				let drag: DragState = null
				let preview: MetricsRange | null = null

				yield* Stream.runForEach(changes, (next) =>
					Effect.sync(() => {
						current = next
					}),
				).pipe(Effect.forkScoped)

				const report = () => {
					Queue.offerUnsafe(queue, { kind: 'gesture', preview, dragging: drag !== null })
				}
				const commit = (range: MetricsRange) => {
					Queue.offerUnsafe(queue, { kind: 'commit', range })
				}

				const dayFromEvent = (clientX: number) => {
					const rect = track.getBoundingClientRect()
					if (rect.width === 0) {
						return null
					}
					return dayAtFraction((clientX - rect.left) / rect.width, current.earliest, current.latest)
				}

				const beginDrag = (event: PointerEvent) => {
					const day = dayFromEvent(event.clientX)
					if (!day) {
						return
					}
					track.setPointerCapture(event.pointerId)
					drag = { anchorDay: day, pointerId: event.pointerId, moved: false }
					preview = rangeFromDrag(day, day, current.range.bucket, current.bounds)
					report()
				}

				const continueDrag = (event: PointerEvent) => {
					if (!drag || event.pointerId !== drag.pointerId) {
						return
					}
					const day = dayFromEvent(event.clientX)
					if (!day) {
						return
					}
					if (day !== drag.anchorDay) {
						drag.moved = true
					}
					const next = rangeFromDrag(drag.anchorDay, day, current.range.bucket, current.bounds)
					// Snapping bounds how many distinct selections a drag makes: a repeat paints nothing new.
					if (preview === null || !sameRange(preview, next)) {
						preview = next
						report()
					}
				}

				const endDrag = (event: PointerEvent) => {
					if (!drag || event.pointerId !== drag.pointerId) {
						return
					}
					track.releasePointerCapture(event.pointerId)
					const { moved } = drag
					const dropped = preview
					drag = null
					preview = null
					report()
					// A click that never moved selects nothing: committing the bucket under the pointer would collapse a
					// twelve-week selection to one week on a stray click.
					if (!moved) {
						return
					}
					if (dropped !== null && !sameRange(dropped, current.range)) {
						commit(dropped)
					}
				}

				// Arrows move the range by a bucket, shift+arrows resize it from the right edge.
				const nudge = (event: KeyboardEvent) => {
					const step = bucketDays(current.range.bucket)
					const direction = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
					if (direction === 0) {
						return
					}
					event.preventDefault()
					const from = preview ?? current.range
					preview = event.shiftKey
						? rangeFromDrag(from.from, addDays(from.to, direction), current.range.bucket, current.bounds)
						: rangeFromDrag(
								addDays(from.from, direction),
								addDays(from.to, direction),
								current.range.bucket,
								current.bounds,
							)
					report()
				}

				const commitNudge = () => {
					if (!preview || drag) {
						return
					}
					const nudged = preview
					preview = null
					report()
					if (!sameRange(nudged, current.range)) {
						commit(nudged)
					}
				}

				yield* Effect.acquireRelease(
					Effect.sync(() => {
						track.addEventListener('pointerdown', beginDrag)
						track.addEventListener('pointermove', continueDrag)
						track.addEventListener('pointerup', endDrag)
						track.addEventListener('pointercancel', endDrag)
						track.addEventListener('keydown', nudge)
						track.addEventListener('keyup', commitNudge)
						track.addEventListener('blur', commitNudge)
					}),
					() =>
						Effect.sync(() => {
							track.removeEventListener('pointerdown', beginDrag)
							track.removeEventListener('pointermove', continueDrag)
							track.removeEventListener('pointerup', endDrag)
							track.removeEventListener('pointercancel', endDrag)
							track.removeEventListener('keydown', nudge)
							track.removeEventListener('keyup', commitNudge)
							track.removeEventListener('blur', commitNudge)
						}),
				)
			}),
		),
)

const toMessage = (report: BrushReport) =>
	report.kind === 'gesture'
		? RangeBrushMessage.ChangedGesture({ preview: report.preview, dragging: report.dragging })
		: RangeBrushMessage.CommittedRange({ range: report.range })

// The page's range control: a daily spend strip you drag a selection across. The handles snap to the bucket, the strip is
// always the full history, and the coverage floor is drawn hatched. Raw dollars only: no ratio appears at day resolution.
// Draw it as `RangeBrush(h, { props: { days, range, bounds, attributionStartDate, class? }, onEmit: { RequestedChangeRange: ({ range }) => msg } })`.
export const RangeBrush = Html.component({
	name: 'RangeBrush',
	props: RangeBrushProps,
	model: Schema.Struct({ preview: Schema.NullOr(opaque<MetricsRange>()), dragging: Schema.Boolean }),
	message: RangeBrushMessage,
	events: RangeBrushEvents,
}).make({
	init: () => ({ preview: null, dragging: false }),
	update: {
		ChangedGesture: ($, { preview, dragging }) => $.evolve({ preview, dragging }),
		CommittedRange: ($, { range }) => $.emit(RangeBrushEvents.RequestedChangeRange({ range })),
	},
	view: (h, model) => {
		const { days, range, bounds, attributionStartDate } = h.props
		const maxCost = Math.max(1, ...days.map((day) => day.costUsd))
		const earliest = days[0]?.date ?? range.from
		const latest = days[days.length - 1]?.date ?? range.to

		// Paint the in-flight selection; fall back to the committed one at rest.
		const shown = model.preview ?? range

		const total = (daysBetween(earliest, latest) ?? 0) + 1
		// Clamped to the strip: a weekly range ends on the current week's Sunday, up to six days past `latest`.
		const offsetOf = (day: string) => Math.min(100, Math.max(0, ((daysBetween(earliest, day) ?? 0) / total) * 100))
		const selectionLeft = offsetOf(shown.from)
		const selectionRight = Math.min(100, offsetOf(shown.to) + 100 / total)
		const lockRight = attributionStartDate ? Math.min(100, offsetOf(attributionStartDate) + 100 / total) : 0

		const label = `${formatBucketLabel(shown.from)} – ${formatBucketLabel(shown.to)} · ${formatRangeLength(shown)}`

		const barClass = (day: DayCost) => {
			if (attributionStartDate !== null && day.date <= attributionStartDate) {
				return 'bg-destructive/25'
			}
			return day.date >= shown.from && day.date <= shown.to ? 'bg-primary' : 'bg-muted-foreground/30'
		}

		return h.div.class(cn('flex flex-col gap-1', h.props.class)).children(
			h.div
				.class('flex items-baseline justify-between gap-3 text-xs')
				.children(
					h.span.class('font-medium').children(label),
					h.span
						.class('text-muted-foreground')
						.children(
							`daily spend · ${range.bucket === 'week' ? 'snapping to Mondays' : 'snapping to days'}`,
						),
				),
			h.div
				.attrs({
					role: 'slider',
					tabindex: '0',
					'aria-label': 'Metrics date range',
					'aria-valuetext': label,
					'aria-valuemin': '0',
					'aria-valuemax': String(total),
					'aria-valuenow': String(daysBetween(earliest, shown.from) ?? 0),
				})
				.class(
					cn(
						'relative h-20 w-full touch-none select-none rounded-sm border bg-muted/30',
						'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
						model.dragging ? 'cursor-grabbing' : 'cursor-crosshair',
					),
				)
				.onMount(TrackBrush({ earliest, latest, range, bounds }).pipe(Mount.map(toMessage)))
				.children(
					// Uncovered history: hatched, and the handles will not enter it.
					lockRight > 0
						? h.div
								.key('lock')
								.attr('aria-hidden', 'true')
								.class(
									'absolute inset-y-0 left-0 rounded-l-sm bg-[repeating-linear-gradient(45deg,transparent,transparent_3px,var(--destructive)_3px,var(--destructive)_4px)] opacity-40',
								)
								.style({ width: `${lockRight}%` })
						: undefined,
					h.div
						.key('selection')
						.attr('aria-hidden', 'true')
						.class('absolute inset-y-0 bg-primary/10')
						.style({ left: `${selectionLeft}%`, width: `${Math.max(0, selectionRight - selectionLeft)}%` }),
					// Bars. Absolute rather than flex so a bar's x position is a pure function of its date, as the handles' is.
					...days.map((day, index) =>
						h.div
							.key(day.date)
							.attr('aria-hidden', 'true')
							.class(cn('absolute bottom-0', barClass(day)))
							.style({
								left: `${(index / total) * 100}%`,
								width: `${100 / total}%`,
								height: `${Math.max(1, (day.costUsd / maxCost) * 100)}%`,
							}),
					),
					...[selectionLeft, selectionRight].map((position, index) =>
						h.div
							.key(index === 0 ? 'from' : 'to')
							.attr('aria-hidden', 'true')
							.class('absolute inset-y-[-2px] w-[3px] -translate-x-1/2 rounded-full bg-primary')
							.style({ left: `${position}%` }),
					),
				),
			h.div
				.class('flex justify-between text-[10px] text-muted-foreground')
				.children(
					h.span.key('earliest').children(formatBucketLabel(earliest)),
					attributionStartDate
						? h.span
								.key('attribution')
								.children(`attribution starts ${formatBucketLabel(attributionStartDate)}`)
						: undefined,
					h.span.key('latest').children(formatBucketLabel(latest)),
				),
		)
	},
})
