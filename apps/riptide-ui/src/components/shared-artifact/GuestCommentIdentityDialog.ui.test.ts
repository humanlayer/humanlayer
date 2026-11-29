import { Story } from '@effect/ui/testing'
import { assert, describe, it } from '@effect/vitest'
import { Effect } from 'effect'

import { GuestCommentIdentityDialog, GuestCommentIdentityDialogEvents } from './GuestCommentIdentityDialog.ui'

// The message tags are the component's own; a Story sends them by shape.
describe('GuestCommentIdentityDialog', () => {
	it.effect('submits the typed name and email, and leaves an empty email out', () =>
		Effect.gen(function* () {
			const s = yield* Story.make(GuestCommentIdentityDialog, { open: true })
			s.send({ _tag: 'UpdatedName', value: 'Ada' })
			s.send({ _tag: 'UpdatedEmail', value: '' })
			s.send({ _tag: 'ClickedContinue' })
			s.emitted(GuestCommentIdentityDialogEvents.Submitted({ guestName: 'Ada', guestEmail: undefined }))
			s.send({ _tag: 'UpdatedEmail', value: 'ada@example.com' })
			s.send({ _tag: 'PressedSubmitHotkey' })
			s.emitted(GuestCommentIdentityDialogEvents.Submitted({ guestName: 'Ada', guestEmail: 'ada@example.com' }))
		}),
	)

	it.effect('does not submit while the name is blank', () =>
		Effect.gen(function* () {
			const s = yield* Story.make(GuestCommentIdentityDialog, { open: true })
			s.send({ _tag: 'UpdatedName', value: '   ' })
			s.send({ _tag: 'PressedSubmitHotkey' })
			s.send({ _tag: 'ClickedContinue' })
			assert.deepStrictEqual(s.model, { name: '   ', email: '' })
		}),
	)

	it.effect('asks to go back from the button and from the Escape hotkey', () =>
		Effect.gen(function* () {
			const s = yield* Story.make(GuestCommentIdentityDialog, { open: true })
			s.send({ _tag: 'ClickedBack' })
			s.emitted(GuestCommentIdentityDialogEvents.RequestedBack())
			s.send({ _tag: 'PressedCancelHotkey' })
			s.emitted(GuestCommentIdentityDialogEvents.RequestedBack())
		}),
	)

	it.effect('holds its scope and hotkeys only while open', () =>
		Effect.gen(function* () {
			const open = yield* Story.make(GuestCommentIdentityDialog, { open: true })
			assert.deepStrictEqual(open.subscriptions, ['scope', 'submit-hotkey', 'cancel-hotkey'])
			const closed = yield* Story.make(GuestCommentIdentityDialog, { open: false })
			assert.deepStrictEqual(closed.subscriptions, [])
		}),
	)
})
