import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { ConfirmDelete, HostDeleteDialog, HostDeleteDialogEvents, HostDeleteDialogMessage } from './HostDeleteDialog.ui'
import {
	ConfirmStop,
	LocalDaemonStopDialog,
	LocalDaemonStopDialogEvents,
	LocalDaemonStopDialogMessage,
} from './LocalDaemonStopDialog.ui'
import {
	PersonalAccessTokenRevokeDialog,
	PersonalAccessTokenRevokeDialogEvents,
	PersonalAccessTokenRevokeDialogMessage,
} from './PersonalAccessTokenRevokeDialog.ui'

const confirm = async () => {}
const keys = (subscriptions: ReadonlyArray<string>) => subscriptions.map((key) => key.split(':')[0])

it('host delete: listens for its hotkeys only while open', () => {
	const closed = Story.start(HostDeleteDialog, {
		open: false,
		displayName: 'mac',
		isPending: false,
		onConfirm: confirm,
	})
	expect(closed.subscriptions).toEqual([])
	const open = Story.start(HostDeleteDialog, { open: true, displayName: 'mac', isPending: false, onConfirm: confirm })
	expect(keys(open.subscriptions)).toEqual(['scope', 'confirm-hotkey', 'escape-hotkey'])
})

it('host delete: confirms once while the first confirm runs, and refuses to close meanwhile', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(HostDeleteDialog, {
				open: true,
				displayName: 'mac',
				isPending: false,
				onConfirm: confirm,
			})
			s.send(HostDeleteDialogMessage.ClickedConfirm()).expectExact(ConfirmDelete).keepPending(ConfirmDelete)
			expect(s.model.confirming).toBe(true)
			s.send(HostDeleteDialogMessage.PressedConfirmHotkey())
			s.send(HostDeleteDialogMessage.PressedEscapeHotkey())
			s.send(HostDeleteDialogMessage.ClickedCancel())
			expect(s.pending).toHaveLength(1)
			s.resolve(ConfirmDelete, HostDeleteDialogMessage.SucceededConfirmDelete()).emitted(
				HostDeleteDialogEvents.Confirmed(),
			)
			expect(s.model.confirming).toBe(false)
			s.send(HostDeleteDialogMessage.ClickedCancel()).emitted(HostDeleteDialogEvents.RequestedClose())
		}).pipe(Effect.scoped),
	))

it('host delete: does not confirm or close while the parent reports a pending delete', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(HostDeleteDialog, {
				open: true,
				displayName: 'mac',
				isPending: true,
				onConfirm: confirm,
			})
			s.send(HostDeleteDialogMessage.ClickedConfirm())
			s.send(HostDeleteDialogMessage.ClickedCancel())
			expect(s.pending).toHaveLength(0)
			expect(s.model.confirming).toBe(false)
		}).pipe(Effect.scoped),
	))

it('local daemon stop: confirms once and closes only when idle', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(LocalDaemonStopDialog, { open: true, onConfirm: confirm })
			s.send(LocalDaemonStopDialogMessage.PressedConfirmHotkey())
				.expectExact(ConfirmStop)
				.keepPending(ConfirmStop)
			s.send(LocalDaemonStopDialogMessage.ClickedConfirm())
			s.send(LocalDaemonStopDialogMessage.ClickedCancel())
			expect(s.pending).toHaveLength(1)
			s.resolve(ConfirmStop, LocalDaemonStopDialogMessage.FailedConfirmStop())
			s.send(LocalDaemonStopDialogMessage.PressedEscapeHotkey()).emitted(
				LocalDaemonStopDialogEvents.RequestedClose(),
			)
		}).pipe(Effect.scoped),
	))

it('token revoke: confirms unless pending, and drops its hotkeys while pending', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const idle = yield* Story.make(PersonalAccessTokenRevokeDialog, {
				open: true,
				tokenName: 'ci',
				isPending: false,
			})
			expect(keys(idle.subscriptions)).toEqual(['scope', 'confirm-hotkey', 'escape-hotkey'])
			idle.send(PersonalAccessTokenRevokeDialogMessage.ClickedConfirm()).emitted(
				PersonalAccessTokenRevokeDialogEvents.Confirmed(),
			)
			idle.send(PersonalAccessTokenRevokeDialogMessage.ClickedCancel()).emitted(
				PersonalAccessTokenRevokeDialogEvents.RequestedClose(),
			)
			const busy = yield* Story.make(PersonalAccessTokenRevokeDialog, {
				open: true,
				tokenName: 'ci',
				isPending: true,
			})
			expect(keys(busy.subscriptions)).toEqual(['scope'])
			busy.send(PersonalAccessTokenRevokeDialogMessage.ClickedConfirm())
		}).pipe(Effect.scoped),
	))
