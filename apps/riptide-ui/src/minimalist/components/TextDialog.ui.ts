import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import {
	ActionState,
	canRunAction,
	idleAction,
	RunAction,
	settledAction,
	startedAction,
} from '@/minimalist/lib/use-action.ui'

import { Dialog } from './Dialog.ui'

const SAVE_FAILURE = 'Could not save changes. Your text is still here. Try again.'

export const TextDialogProps = Schema.Struct({
	title: Schema.String,
	initialValue: Schema.String,
	submitLabel: Schema.String,
	description: Schema.optional(Schema.String),
	multiline: Schema.optional(Schema.Boolean),
	// Saves the trimmed text. A rejection keeps the dialog open and shows the failure.
	onSave: opaque<(value: string) => Promise<unknown>>(),
})
export type TextDialogProps = typeof TextDialogProps.Type

export const TextDialogModel = Schema.Struct({ value: Schema.String, action: ActionState })

export const TextDialogMessage = UiSchema.TaggedEnum({
	UpdatedValue: { value: Schema.String },
	RequestedCloseDialog: {},
	SubmittedDialog: {},
	SettledSave: { ok: Schema.Boolean },
})

// The parent stops drawing the dialog when it hears this: after a save, the Cancel button and Escape.
export const TextDialogEvents = UiSchema.TaggedEnum({ RequestedClose: {} })

/**
 * A modal with one text field (a textarea when `multiline`), Cancel and a submit button. Draw it only while it is
 * open: `TextDialog(h, { props, onEmit: { RequestedClose: () => ... } })`. Two at once in one view each need a `key`.
 */
export const TextDialog = Html.component({
	name: 'TextDialog',
	props: TextDialogProps,
	model: TextDialogModel,
	message: TextDialogMessage,
	events: TextDialogEvents,
}).make({
	init: ({ props }) => ({ value: props.initialValue, action: idleAction }),
	update: {
		UpdatedValue: ($, { value }) => $.evolve({ value }),
		RequestedCloseDialog: ($) => $.emit(TextDialogEvents.RequestedClose()),
		SubmittedDialog: ($) => {
			const text = $.model.value.trim()
			if (!text || !canRunAction($.model.action)) {
				return $.model
			}
			return $.evolve({ action: startedAction }).run(
				RunAction.make({ action: () => $.props.onSave(text) }).pipe(
					Command.map((ok) => TextDialogMessage.SettledSave({ ok })),
				),
			)
		},
		SettledSave: ($, { ok }) => {
			const next = $.evolve({ action: settledAction('inline', ok, SAVE_FAILURE) })
			return ok ? next.emit(TextDialogEvents.RequestedClose()) : next
		},
	},
	view: (h, model) => {
		const { title, description, multiline } = h.props
		const { value, action } = model
		const update = ({ value: next }: { readonly value: string }) => TextDialogMessage.UpdatedValue({ value: next })
		const field = multiline
			? h.textarea
					.attr('rows', '5')
					.attr('aria-label', title)
					.value(value)
					.disabled(action.pending)
					.on('input', update)
			: h.input.attr('aria-label', title).value(value).disabled(action.pending).on('input', update)
		return Dialog(h, {
			title,
			description,
			busy: action.pending,
			error: action.error,
			onClose: TextDialogMessage.RequestedCloseDialog(),
			onSubmit: TextDialogMessage.SubmittedDialog(),
			children: [
				field,
				h.div.class('dialog-actions').children(
					h.button
						.attrs({ type: 'button' })
						.class('btn')
						.disabled(action.pending)
						.on('click', TextDialogMessage.RequestedCloseDialog())
						.children('Cancel'),
					h.button
						.attrs({ type: 'submit' })
						.class('btn primary')
						.disabled(action.pending || !value.trim())
						.children(action.pending ? 'Saving…' : h.props.submitLabel),
				),
			],
		})
	},
})
