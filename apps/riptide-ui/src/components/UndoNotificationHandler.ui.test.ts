import { Component } from '@effect/ui'
import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { UndoLatest, UndoNotificationHandler, UndoNotificationHandlerMessage } from './UndoNotificationHandler.ui'

it('listens for the undo hotkey and runs the undo command when it is pressed', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(UndoNotificationHandler, {})
			expect(s.subscriptions.map((key) => key.split(':')[0])).toEqual(['undo-hotkey'])
			s.send(UndoNotificationHandlerMessage.PressedUndoHotkey()).expectExact(UndoLatest)
			s.resolve(UndoLatest, Component.noop)
		}).pipe(Effect.scoped),
	))
