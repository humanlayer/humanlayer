import { HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { RunAction } from '@/minimalist/lib/use-action.ui'

import { HoldModal } from './Dialog.ui'
import { TextDialog, TextDialogEvents } from './TextDialog.ui'

const props = {
	title: 'Rename task',
	initialValue: 'Fix login',
	submitLabel: 'Save name',
	onSave: () => Promise.resolve(),
}

const input = Locator.attr('aria-label', 'Rename task')
const form = Locator.tag('form')

it('starts from the initial value and keeps submit off while the field is blank', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(TextDialog, props)
			s.expectMount(HoldModal({ busy: false }))
			s.expect(input).toHaveValue('Fix login')
			s.type(input, '   ', { replace: true })
			s.expect(Locator.text('Save name')).toBeDisabled(true)
		}).pipe(Effect.scoped),
	))

it('closes after the save works, and shows the failure when it does not', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(TextDialog, props)
			s.expectMount(HoldModal({ busy: false }))
			s.submit(form)
			s.expectMount(HoldModal({ busy: true }))
			s.expect(Locator.text('Saving…')).toExist()
			s.resolve(RunAction, false)
			s.expectMount(HoldModal({ busy: false }))
			s.expect(Locator.text('Could not save changes. Your text is still here. Try again.')).toExist()
			s.submit(form)
			s.expectMount(HoldModal({ busy: true }))
			s.resolve(RunAction, true).emitted(TextDialogEvents.RequestedClose())
		}).pipe(Effect.scoped),
	))

it('draws a textarea when multiline', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(TextDialog, { ...props, multiline: true })
			s.expectMount(HoldModal({ busy: false }))
			expect(s.get(Locator.tag('textarea'))).toBeDefined()
		}).pipe(Effect.scoped),
	))
