import { Mount, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'

import { openModal } from '@/minimalist/lib/modal'

const Placement = Schema.Literals(['above-start', 'below-start', 'below-end', 'above-end'])
type Placement = typeof Placement.Type

const DEFAULT_WIDTH = 260

// The React menu was drawn in a portal under the minimalist root, so it inherited only what that root sets. Drawn in
// place it would inherit from wherever its trigger sits: this puts the portal's values back.
const PORTAL_INHERITANCE = {
	fontFamily: 'var(--font)',
	fontSize: '13px',
	lineHeight: '1.5',
	fontStyle: 'normal',
	fontWeight: 'normal',
	letterSpacing: 'normal',
	textTransform: 'none',
	textAlign: 'start',
	textIndent: '0',
	wordSpacing: 'normal',
	whiteSpace: 'normal',
	cursor: 'auto',
} as const

// Everything the open menu does to its dialog, in one mount (an element takes one): shows it as a modal and hands
// focus back on close, tells the trigger its menu is open, places it beside the trigger now and on each resize,
// focuses the first control a frame later, and reports each way the user dismisses it: Escape, the cancel request,
// or a click on the backdrop. Placement is measured, so it is written straight onto the dialog.
export const HoldMenu = Mount.makeStream(
	'HoldMenu',
	{ args: { anchorId: Schema.String, placement: Placement, width: Schema.Number } },
	(dialog: HTMLDialogElement, args) =>
		Stream.callback<void>(
			Effect.fnUntraced(function* (queue) {
				const { placement, width } = args
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						const trigger = document.getElementById(args.anchorId)
						// Hidden while it opens, as React's first render was: a hidden dialog takes no focus from showModal.
						dialog.style.visibility = 'hidden'
						const close = openModal(dialog, trigger)
						// The trigger says its menu is open; the row that holds it keeps its buttons showing by that.
						trigger?.setAttribute('aria-expanded', 'true')
						const place = () => {
							if (!trigger) {
								return
							}
							const rect = trigger.getBoundingClientRect()
							const actualWidth = Math.min(width, window.innerWidth - 16)
							const desiredLeft = placement.endsWith('end') ? rect.right - actualWidth : rect.left
							const left = Math.max(8, Math.min(desiredLeft, window.innerWidth - actualWidth - 8))
							const above = placement.startsWith('above')
							const available = above ? rect.top - 14 : window.innerHeight - rect.bottom - 14
							dialog.style.visibility = ''
							dialog.style.left = `${left}px`
							dialog.style.width = `${actualWidth}px`
							dialog.style.maxHeight = `${Math.max(80, available)}px`
							dialog.style.top = above ? 'auto' : `${rect.bottom + 6}px`
							dialog.style.bottom = above ? `${window.innerHeight - rect.top + 6}px` : 'auto'
						}
						place()
						const frame = requestAnimationFrame(() =>
							dialog.querySelector<HTMLElement>('button:not(:disabled), input')?.focus(),
						)
						const dismiss = () => Queue.offerUnsafe(queue, undefined)
						const onKeyDown = (event: KeyboardEvent) => {
							if (event.key === 'Escape') {
								event.preventDefault()
								dismiss()
							}
						}
						const onCancel = (event: Event) => {
							event.preventDefault()
							dismiss()
						}
						const onClick = (event: MouseEvent) => {
							if (event.target !== dialog) {
								return
							}
							const rect = dialog.getBoundingClientRect()
							if (
								event.clientX < rect.left ||
								event.clientX > rect.right ||
								event.clientY < rect.top ||
								event.clientY > rect.bottom
							) {
								dismiss()
							}
						}
						dialog.addEventListener('keydown', onKeyDown)
						dialog.addEventListener('cancel', onCancel)
						dialog.addEventListener('click', onClick)
						window.addEventListener('resize', place)
						return () => {
							dialog.removeEventListener('keydown', onKeyDown)
							dialog.removeEventListener('cancel', onCancel)
							dialog.removeEventListener('click', onClick)
							// Focus goes back first, so the row still shows the trigger when it arrives.
							close()
							trigger?.setAttribute('aria-expanded', 'false')
							cancelAnimationFrame(frame)
							window.removeEventListener('resize', place)
						}
					}),
					(release) => Effect.sync(release),
				)
			}),
		),
)

const MenuProps = Schema.Struct({
	// The id of the trigger element the menu hangs from: it gets `aria-expanded` while the menu is open.
	anchorId: Schema.String,
	open: Schema.Boolean,
	placement: Schema.optional(Placement),
	width: Schema.optional(Schema.Number),
})

export const MenuEvents = UiSchema.TaggedEnum({ RequestedClose: {} })

const MenuMessage = UiSchema.TaggedEnum({ DismissedMenu: {} })

/**
 * A popover anchored to a trigger. Clicking outside or pressing Escape asks to close it (`RequestedClose`).
 * Positioned with fixed coordinates so it never clips inside a scrolling column. Its items go in the `body` slot:
 *   Menu(h, { props: { anchorId, open }, onEmit: { RequestedClose: () => Closed }, slots: { body: [MenuItem(h, ...)] } })
 * `anchorId` is the `id` of the trigger; the menu is drawn in place, in the top layer, wherever the call sits.
 */
export const Menu = Html.component({
	name: 'MinimalistMenu',
	props: MenuProps,
	model: Schema.Struct({}),
	message: MenuMessage,
	events: MenuEvents,
	slots: ['body'],
}).make({
	init: () => ({}),
	update: {
		DismissedMenu: ($) => $.emit(MenuEvents.RequestedClose()),
	},
	view: (h) => {
		const { anchorId, open, placement, width } = h.props
		if (!open) {
			return h.text('')
		}
		return h.dialog
			.class('pop')
			.attrs({ 'aria-label': 'Options', tabindex: '-1' })
			.style(PORTAL_INHERITANCE)
			.onMount(
				HoldMenu({ anchorId, placement: placement ?? 'below-start', width: width ?? DEFAULT_WIDTH }).pipe(
					Mount.map(() => MenuMessage.DismissedMenu()),
				),
			)
			.children(h.slots.body)
	},
})

/** One row of a menu. Pass `onSelect` as the message the click sends. */
export const MenuItem = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly icon?: View.Input<Msg> | undefined
		readonly label: View.Input<Msg>
		readonly detail?: string | undefined
		readonly checked?: boolean | undefined
		readonly disabled?: boolean | undefined
		readonly onSelect?: Msg | undefined
		/** A shortcut hint on the right, like ⇧⌘A. */
		readonly kbd?: string | undefined
	},
) =>
	h.button
		.attrs({
			type: 'button',
			'aria-disabled': input.disabled === undefined ? undefined : String(input.disabled),
		})
		.class('mi')
		.disabled(input.disabled === true)
		.on('click', () => (input.disabled ? undefined : input.onSelect))
		.children(
			input.icon,
			h.div
				.class('lines')
				.children(h.div.children(input.label), input.detail ? h.div.class('d').children(input.detail) : null),
			h.span.class('sp'),
			input.kbd ? h.span.class('kbd').children(input.kbd) : null,
			input.checked ? h.span.class('check').children('✓') : null,
		)

/** A small heading above a group of rows: `MenuLabel(h).children('Label')`. */
export const MenuLabel = <Msg>(h: Html.H<Msg>) => h.div.class('lbl')

export const MenuSeparator = <Msg>(h: Html.H<Msg>) => h.div.class('sep')
