import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'

import { clampWidth, PANES, saveWidth, storedWidth } from '@/minimalist/lib/panel-widths'

const STEP = 16

const Pane = Schema.Literals(['sidebar', 'task-nav', 'task-right', 'panel', 'changed-files', 'task-sessions'])
const Edge = Schema.Literals(['left', 'right', 'bottom'])

export const ResizeHandleProps = Schema.Struct({ pane: Pane, edge: Edge })
export type ResizeHandleProps = typeof ResizeHandleProps.Type

export const ResizeHandleModel = Schema.Struct({ size: Schema.NullOr(Schema.Number) })

export const ResizeHandleMessage = UiSchema.TaggedEnum({ ChangedSize: { size: Schema.NullOr(Schema.Number) } })

// Pointer drag with capture, arrow keys and double-click all need the element, the minimalist root above it and a conditional preventDefault, so they are one mount. It reports the size kept, or null after a reset.
export const TrackResize = Mount.makeStream(
	'TrackResize',
	{ args: { pane: Pane, edge: Edge } },
	(handle: HTMLElement, args, changes) =>
		Stream.callback<number | null>(
			Effect.fnUntraced(function* (queue) {
				let current = args
				yield* Stream.runForEach(changes, (next) =>
					Effect.sync(() => {
						current = next
					}),
				).pipe(Effect.forkScoped)

				const rootOf = (element: HTMLElement) => element.closest<HTMLElement>('.minimalist-ui')
				const currentSize = (element: HTMLElement) => {
					const rect = element.parentElement?.getBoundingClientRect()
					return (current.edge === 'bottom' ? rect?.height : rect?.width) ?? PANES[current.pane].min
				}
				const reset = (element: HTMLElement) => {
					rootOf(element)?.style.removeProperty(PANES[current.pane].variable)
					Queue.offerUnsafe(queue, null)
				}
				// Sets the size and returns the one kept: a bottom edge keeps the height that shows, since the stylesheet stops a list at its last entry.
				const apply = (element: HTMLElement, next: number) => {
					const { pane, edge } = current
					const root = rootOf(element)
					root?.style.setProperty(PANES[pane].variable, `${next}px`)
					const shown = edge === 'bottom' ? Math.round(currentSize(element)) : next
					const kept = shown > 0 && shown < next ? clampWidth(pane, shown) : next
					if (kept !== next) {
						root?.style.setProperty(PANES[pane].variable, `${kept}px`)
					}
					Queue.offerUnsafe(queue, kept)
					return kept
				}

				const onPointerDown = (event: PointerEvent) => {
					if (event.button !== 0) {
						return
					}
					event.preventDefault()
					const { pane, edge } = current
					const rows = edge === 'bottom'
					const start = rows ? event.clientY : event.clientX
					const startSize = currentSize(handle)
					let latest = startSize
					const root = rootOf(handle)
					const resizing = rows ? 'pane-resizing-rows' : 'pane-resizing'
					handle.setPointerCapture(event.pointerId)
					root?.classList.add(resizing)
					const move = (moveEvent: PointerEvent) => {
						const delta = (rows ? moveEvent.clientY : moveEvent.clientX) - start
						latest = apply(handle, clampWidth(pane, startSize + (edge === 'left' ? -delta : delta)))
					}
					const stop = () => {
						handle.removeEventListener('pointermove', move)
						handle.removeEventListener('pointerup', stop)
						handle.removeEventListener('pointercancel', stop)
						root?.classList.remove(resizing)
						saveWidth(pane, latest)
					}
					handle.addEventListener('pointermove', move)
					handle.addEventListener('pointerup', stop)
					handle.addEventListener('pointercancel', stop)
				}

				const onKeyDown = (event: KeyboardEvent) => {
					const { pane, edge } = current
					const rows = edge === 'bottom'
					const grow = rows ? 'ArrowDown' : edge === 'right' ? 'ArrowRight' : 'ArrowLeft'
					const shrink = rows ? 'ArrowUp' : edge === 'right' ? 'ArrowLeft' : 'ArrowRight'
					if (event.key !== grow && event.key !== shrink) {
						return
					}
					event.preventDefault()
					const next = apply(
						handle,
						clampWidth(pane, currentSize(handle) + (event.key === grow ? STEP : -STEP)),
					)
					saveWidth(pane, next)
				}

				const onDoubleClick = () => {
					reset(handle)
					saveWidth(current.pane, null)
				}

				yield* Effect.acquireRelease(
					Effect.sync(() => {
						handle.addEventListener('pointerdown', onPointerDown)
						handle.addEventListener('keydown', onKeyDown)
						handle.addEventListener('dblclick', onDoubleClick)
					}),
					() =>
						Effect.sync(() => {
							handle.removeEventListener('pointerdown', onPointerDown)
							handle.removeEventListener('keydown', onKeyDown)
							handle.removeEventListener('dblclick', onDoubleClick)
						}),
				)
			}),
		),
)

/**
 * A drag edge for a pane. `edge` is the side of the pane it sits on: dragging away from the
 * pane makes it bigger. A left or right edge sets a width, a bottom edge sets a height.
 * Double-click resets the default size; arrow keys move it in steps.
 * The drag measures `parentElement`, so draw it directly inside the pane's own element.
 */
export const ResizeHandle = Html.component({
	name: 'ResizeHandle',
	props: ResizeHandleProps,
	model: ResizeHandleModel,
	message: ResizeHandleMessage,
}).make({
	init: ({ props }) => ({ size: storedWidth(props.pane) }),
	update: {
		ChangedSize: ($, { size }) => $.evolve({ size }),
	},
	view: (h, model) => {
		const { pane, edge } = h.props
		const { label, min, max } = PANES[pane]
		return h.div
			.class(`resize-handle ${edge}`)
			.attrs({
				role: 'separator',
				'aria-orientation': edge === 'bottom' ? 'horizontal' : 'vertical',
				'aria-label': `Resize ${label}`,
				'aria-valuemin': String(min),
				'aria-valuemax': String(max),
				'aria-valuenow': model.size === null ? undefined : String(model.size),
				tabindex: '0',
				title: 'Drag to resize. Double-click to reset.',
			})
			.onMount(TrackResize({ pane, edge }).pipe(Mount.map((size) => ResizeHandleMessage.ChangedSize({ size }))))
	},
})
