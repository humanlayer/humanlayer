import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import {
	HostUpdateConfirmDialog,
	HostUpdateConfirmDialogEvents,
	HostUpdateConfirmDialogMessage,
} from './HostUpdateConfirmDialog.ui'

const props = { targetDaemonVersion: '1.2.3', activeSessionCount: 2, oldSelfUpdater: false }
const keys = (subscriptions: ReadonlyArray<string>) => subscriptions.map((key) => key.split(':')[0])

it('host update confirm: listens for its hotkeys only while open', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const closed = yield* Story.make(HostUpdateConfirmDialog, { open: false, ...props })
			expect(closed.subscriptions).toEqual([])
			const open = yield* Story.make(HostUpdateConfirmDialog, { open: true, ...props })
			expect(keys(open.subscriptions)).toEqual(['scope', 'confirm-hotkey', 'escape-hotkey'])
		}).pipe(Effect.scoped),
	))

it('host update confirm: confirming asks to close, then confirms; cancelling and Escape only close', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(HostUpdateConfirmDialog, { open: true, ...props })
			s.send(HostUpdateConfirmDialogMessage.ClickedUpdate()).emitted(
				HostUpdateConfirmDialogEvents.RequestedClose(),
				HostUpdateConfirmDialogEvents.Confirmed(),
			)
			s.send(HostUpdateConfirmDialogMessage.PressedConfirmHotkey()).emitted(
				HostUpdateConfirmDialogEvents.RequestedClose(),
				HostUpdateConfirmDialogEvents.Confirmed(),
			)
			s.send(HostUpdateConfirmDialogMessage.ClickedCancel()).emitted(
				HostUpdateConfirmDialogEvents.RequestedClose(),
			)
			s.send(HostUpdateConfirmDialogMessage.PressedEscapeHotkey()).emitted(
				HostUpdateConfirmDialogEvents.RequestedClose(),
			)
		}).pipe(Effect.scoped),
	))
