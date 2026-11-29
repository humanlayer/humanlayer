import { HtmlServer } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import {
	RenameSessionDialogContent,
	RenameSessionDialogContentMessage,
	RenameSessionDialogEvents,
} from './RenameSessionDialog.ui'
import {
	RenameTaskDialog,
	RenameTaskDialogContent,
	RenameTaskDialogContentMessage,
	RenameTaskDialogEvents,
} from './RenameTaskDialog.ui'

const keys = (subscriptions: ReadonlyArray<string>) => subscriptions.map((key) => key.split(':')[0])

it('session: listens for its hotkeys and scope only while open', () => {
	const closed = Story.start(RenameSessionDialogContent, { sessionId: 's1', currentName: 'Old', isOpen: false })
	expect(closed.subscriptions).toEqual([])
	const open = Story.start(RenameSessionDialogContent, { sessionId: 's1', currentName: 'Old', isOpen: true })
	expect(keys(open.subscriptions)).toEqual([
		'rename-session-save-hotkey',
		'rename-session-escape-hotkey',
		'rename-session-scope',
	])
})

it('session: starts from the current name; the hotkey saves only a changed, non-empty name', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(RenameSessionDialogContent, {
				sessionId: 's1',
				currentName: 'Old',
				isOpen: true,
			})
			expect(s.model.name).toBe('Old')
			s.send(RenameSessionDialogContentMessage.PressedSaveHotkey())
			s.send(RenameSessionDialogContentMessage.UpdatedName({ value: '  Old  ' }))
			s.send(RenameSessionDialogContentMessage.PressedSaveHotkey())
			s.send(RenameSessionDialogContentMessage.UpdatedName({ value: '   ' }))
			s.send(RenameSessionDialogContentMessage.PressedSaveHotkey())
			s.send(RenameSessionDialogContentMessage.UpdatedName({ value: '  New  ' }))
			s.send(RenameSessionDialogContentMessage.PressedSaveHotkey()).emitted(
				RenameSessionDialogEvents.Saved({ sessionId: 's1', name: 'New' }),
				RenameSessionDialogEvents.RequestedClose(),
			)
		}).pipe(Effect.scoped),
	))

it('session: the save button and Enter save an unchanged name, but never an empty one or without a session', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(RenameSessionDialogContent, {
				sessionId: 's1',
				currentName: 'Old',
				isOpen: true,
			})
			s.send(RenameSessionDialogContentMessage.RequestedSave()).emitted(
				RenameSessionDialogEvents.Saved({ sessionId: 's1', name: 'Old' }),
				RenameSessionDialogEvents.RequestedClose(),
			)
			s.send(RenameSessionDialogContentMessage.UpdatedName({ value: '  ' }))
			s.send(RenameSessionDialogContentMessage.RequestedSave())
			s.send(RenameSessionDialogContentMessage.RequestedClose()).emitted(
				RenameSessionDialogEvents.RequestedClose(),
			)
			const orphan = yield* Story.make(RenameSessionDialogContent, {
				sessionId: null,
				currentName: 'Old',
				isOpen: true,
			})
			orphan.send(RenameSessionDialogContentMessage.RequestedSave())
		}).pipe(Effect.scoped),
	))

it('task: saves the trimmed name with its task id', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(RenameTaskDialogContent, { taskId: 't1', currentName: 'Old', isOpen: true })
			s.send(RenameTaskDialogContentMessage.UpdatedName({ value: ' New ' }))
			s.send(RenameTaskDialogContentMessage.PressedSaveHotkey()).emitted(
				RenameTaskDialogEvents.Saved({ taskId: 't1', name: 'New' }),
				RenameTaskDialogEvents.RequestedClose(),
			)
		}).pipe(Effect.scoped),
	))

const render = (isAdminOverride: boolean) =>
	Effect.runPromise(
		HtmlServer.renderToHtml(RenameTaskDialog, {
			taskId: 't1',
			currentName: 'Old',
			isOpen: true,
			isAdminOverride,
		}).pipe(Effect.map(({ html }) => html)),
	)

it('task: draws the title and the field, and the admin warning only for an admin override', async () => {
	const plain = await render(false)
	expect(plain).toContain('Rename task')
	expect(plain).toContain('id="rename-task-name"')
	expect(plain).toContain('Task name')
	expect(plain).not.toContain('As an admin')
	const admin = await render(true)
	expect(admin).toContain("As an admin, you can rename another user's session.")
	expect(admin).toContain('text-destructive')
})
