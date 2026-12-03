import { Mount, type View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'

import { openModal } from '@/minimalist/lib/modal'

// Shows the dialog as a modal while it lives, and submits on ⌘Enter or Ctrl+Enter from anywhere inside, unless it is
// `busy`. One mount does both: an element takes one, and a descendant's own key handler would hide the key from the
// dialog's.
export const HoldModal = Mount.makeStream(
	'HoldModal',
	{ args: { busy: Schema.Boolean } },
	(dialog: HTMLDialogElement, args, changes) =>
		Stream.callback<void>(
			Effect.fnUntraced(function* (queue) {
				let busy = args.busy
				yield* Stream.runForEach(changes, (next) =>
					Effect.sync(() => {
						busy = next.busy
					}),
				).pipe(Effect.forkScoped)
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						const close = openModal(dialog)
						const onKeyDown = (event: KeyboardEvent) => {
							if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) {
								return
							}
							event.preventDefault()
							if (!busy) {
								Queue.offerUnsafe(queue, undefined)
							}
						}
						dialog.addEventListener('keydown', onKeyDown)
						return { close, onKeyDown }
					}),
					({ close, onKeyDown }) =>
						Effect.sync(() => {
							dialog.removeEventListener('keydown', onKeyDown)
							close()
						}),
				)
			}),
		),
)

/**
 * A modal form: a title, an optional line of description, then the fields and a
 * `dialog-actions` row as children. Escape closes it unless it is `busy` saving, and ⌘Enter
 * submits it from anywhere inside.
 * `error` shows at the bottom and is read out when it appears.
 * Draw it only while it is open, as the React one was. Two dialogs in one view each need a `key`.
 */
export const Dialog = <Msg, C extends View.Children<Msg>>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly title: string
		readonly description?: string | undefined
		readonly busy?: boolean | undefined
		readonly error?: string | null | undefined
		readonly onClose: Msg
		readonly onSubmit: Msg
		readonly children: C
	},
) => {
	const busy = input.busy ?? false
	const titleId = h.id('dialog-title', input.key)
	return h.dialog
		.class('text-dialog')
		.attrs({ 'aria-labelledby': titleId })
		.on('cancel', () => (busy ? undefined : input.onClose), { preventDefault: 'always' })
		.onMount(HoldModal({ busy }).pipe(Mount.map(() => input.onSubmit)))
		.children(
			h.form.on('submit', input.onSubmit).children(
				h.h2.attrs({ id: titleId }).children(input.title),
				input.description ? h.p.children(input.description) : null,
				input.children,
				h.p
					.class('dialog-error')
					.attrs({ role: 'alert' })
					.children(input.error ? input.error : null),
			),
		)
}
