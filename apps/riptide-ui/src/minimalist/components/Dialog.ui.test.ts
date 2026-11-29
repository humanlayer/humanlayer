import { UiSchema } from '@effect/ui'
import { Html, HtmlServer } from '@effect/ui/html'
import { HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { Dialog, HoldModal } from './Dialog.ui'

const HostMessage = UiSchema.TaggedEnum({ RequestedCloseDialog: {}, SubmittedDialog: {} })
const HostEvents = UiSchema.TaggedEnum({ Closed: {}, Submitted: {} })

const Host = Html.component({
	name: 'DialogHost',
	props: Schema.Struct({
		busy: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
		description: Schema.optional(Schema.String),
	}),
	model: Schema.Struct({}),
	message: HostMessage,
	events: HostEvents,
}).make({
	init: () => ({}),
	update: {
		RequestedCloseDialog: ($) => $.emit(HostEvents.Closed()),
		SubmittedDialog: ($) => $.emit(HostEvents.Submitted()),
	},
	view: (h) =>
		Dialog(h, {
			title: 'Rename task',
			description: h.props.description,
			busy: h.props.busy,
			error: h.props.error,
			onClose: HostMessage.RequestedCloseDialog(),
			onSubmit: HostMessage.SubmittedDialog(),
			children: [h.input.attrs({ type: 'text', 'aria-label': 'Name' })],
		}),
})

const render = (props: { busy: boolean; error: string | null; description?: string }) =>
	Effect.runPromise(HtmlServer.renderToHtml(Host, props).pipe(Effect.map(({ html }) => html)))

it('draws the title, description, fields and an empty alert, labelled by the title', async () => {
	const html = await render({ busy: false, error: null, description: 'Pick a new name.' })
	expect(html).toMatch(/<dialog[^>]*class="text-dialog"[^>]*aria-labelledby="([^"]+)"/)
	const id = /aria-labelledby="([^"]+)"/.exec(html)?.[1]
	expect(html).toContain(`<h2 id="${id}">Rename task</h2>`)
	expect(html).toContain('<p>Pick a new name.</p>')
	expect(html).toMatch(/<p class="dialog-error" role="alert"><\/p>/)
})

it('shows the error in the alert', async () => {
	expect(await render({ busy: false, error: 'Could not save.' })).toContain('role="alert">Could not save.</p>')
})

it('submits from the form, and shows the modal through one mount that knows when it is busy', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(Host, { busy: false, error: null })
			s.expectMount(HoldModal({ busy: false }))
				.submit(Locator.tag('form'))
				.emitted(HostEvents.Submitted())
			s.mounted(HoldModal, undefined).emitted(HostEvents.Submitted())
		}).pipe(Effect.scoped),
	))
