import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { HostUpdateControl, HostUpdateControlEvents, HostUpdateControlMessage } from './HostUpdateControl.ui'

const props = {
	updateState: 'outdated',
	updatable: true,
	targetDaemonVersion: '1.2.3',
	updateError: null,
	installCommand: 'curl -fsSL https://example.com/install.sh | sh',
	isRequesting: false,
	activeSessionCount: 0,
	oldSelfUpdater: false,
} as const

it('host update control: an idle host updates at once', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(HostUpdateControl, props)
			s.send(HostUpdateControlMessage.ClickedUpdate()).emitted(HostUpdateControlEvents.RequestedUpdate())
			expect(s.model.confirmOpen).toBe(false)
		}).pipe(Effect.scoped),
	))

it('host update control: running sessions or an old updater ask for confirmation first', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const busy = yield* Story.make(HostUpdateControl, { ...props, activeSessionCount: 2 })
			busy.send(HostUpdateControlMessage.ClickedUpdate())
			expect(busy.model.confirmOpen).toBe(true)
			busy.send(HostUpdateControlMessage.RequestedCloseConfirmDialog())
			expect(busy.model.confirmOpen).toBe(false)

			const old = yield* Story.make(HostUpdateControl, { ...props, oldSelfUpdater: true })
			old.send(HostUpdateControlMessage.ClickedUpdate())
			expect(old.model.confirmOpen).toBe(true)
			old.send(HostUpdateControlMessage.ConfirmedUpdate()).emitted(HostUpdateControlEvents.RequestedUpdate())
		}).pipe(Effect.scoped),
	))
