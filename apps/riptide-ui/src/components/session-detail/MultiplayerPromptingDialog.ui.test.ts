import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import {
	MultiplayerPromptingDialog,
	MultiplayerPromptingDialogEvents,
	MultiplayerPromptingDialogMessage,
} from './MultiplayerPromptingDialog.ui'

const props = {
	open: true,
	members: [
		{ id: 'u1', email: 'ada@example.com' },
		{ id: 'u2', email: 'grace@example.com' },
	],
	currentUserIds: ['u1'],
	initialDuration: '1h',
} as const

it('multiplayer prompting dialog: starts from the roster and duration it was given', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(MultiplayerPromptingDialog, props)
			expect(s.model).toEqual({ userIds: ['u1'], duration: '1h' })
		}).pipe(Effect.scoped),
	))

it('multiplayer prompting dialog: saves the edited roster and duration, and nothing without a person', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(MultiplayerPromptingDialog, props)
			s.send(MultiplayerPromptingDialogMessage.PickedUser({ userId: 'u2' }))
			s.send(MultiplayerPromptingDialogMessage.ClickedDuration({ duration: 'unlimited' }))
			s.send(MultiplayerPromptingDialogMessage.ClickedSave()).emitted(
				MultiplayerPromptingDialogEvents.RequestedSave({ userIds: ['u1', 'u2'], duration: 'unlimited' }),
			)
			s.send(MultiplayerPromptingDialogMessage.ClickedRemoveUser({ userId: 'u1' }))
			s.send(MultiplayerPromptingDialogMessage.ClickedRemoveUser({ userId: 'u2' }))
			s.send(MultiplayerPromptingDialogMessage.PressedSubmitHotkey())
			expect(s.model.userIds).toEqual([])
		}).pipe(Effect.scoped),
	))

it('multiplayer prompting dialog: closes and ends on request, and listens for Mod+Enter only while open', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(MultiplayerPromptingDialog, props)
			s.send(MultiplayerPromptingDialogMessage.ClickedEnd()).emitted(
				MultiplayerPromptingDialogEvents.RequestedEnd(),
			)
			s.send(MultiplayerPromptingDialogMessage.ClickedClose()).emitted(
				MultiplayerPromptingDialogEvents.RequestedClose(),
			)
			s.send(MultiplayerPromptingDialogMessage.RequestedCloseDialog()).emitted(
				MultiplayerPromptingDialogEvents.RequestedClose(),
			)
			expect(s.subscriptions.length).toBe(1)
			const closed = yield* Story.make(MultiplayerPromptingDialog, { ...props, open: false })
			expect(closed.subscriptions).toEqual([])
		}).pipe(Effect.scoped),
	))
