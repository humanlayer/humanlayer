import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { CopyButton, CopyButtonEvents, CopyButtonMessage, CopyText } from './CopyButton.ui'

const props = { text: () => 'copied', label: 'Copy code' }

it('shows the check mark for a moment after a copy, and restarts the moment on a second copy', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(CopyButton, props)
			expect(s.subscriptions).toEqual([])
			s.send(CopyButtonMessage.ClickedCopy()).expectExact(CopyText)
			s.resolve(CopyText, CopyButtonMessage.SucceededCopyText())
			expect(s.model.copied).toBe(true)
			expect(s.subscriptions).toEqual(['confirmation:1'])
			s.send(CopyButtonMessage.ClickedCopy()).expectExact(CopyText)
			s.resolve(CopyText, CopyButtonMessage.SucceededCopyText())
			expect(s.subscriptions).toEqual(['confirmation:2'])
			s.send(CopyButtonMessage.ElapsedConfirmation())
			expect(s.model.copied).toBe(false)
		}).pipe(Effect.scoped),
	))

it('asks for a toast when the clipboard refuses', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(CopyButton, props)
			s.send(CopyButtonMessage.ClickedCopy()).expectExact(CopyText)
			s.resolve(CopyText, CopyButtonMessage.FailedCopyText()).emitted(
				CopyButtonEvents.RequestedToast({ text: 'Could not copy. Select the text and copy it by hand.' }),
			)
			expect(s.model.copied).toBe(false)
		}).pipe(Effect.scoped),
	))
