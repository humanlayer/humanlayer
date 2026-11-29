import { HtmlLocator, HtmlPlay } from '@effect/ui/html/testing'
import { Locator, TestHost } from '@effect/ui/testing'
import { it } from '@effect/vitest'
import { Effect } from 'effect'
import { afterEach, beforeEach, expect, vi } from 'vitest'

import { scopeManager } from '@/hooks/hotkeys/scopeManager'
import { useLocalDaemonPolicyStore, whenLocalDaemonPolicySettled } from '@/hooks/stores/localDaemonPolicyStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { LocalDaemonSetting } from './LocalDaemonSetting.ui'

const desktop = vi.hoisted(() => ({ setDaemonManagement: vi.fn<(enabled: boolean) => Promise<void>>() }))

vi.mock('@/integrations/desktop/daemon', () => ({ setDaemonManagement: desktop.setDaemonManagement }))

const toggle = HtmlLocator.role('switch', { name: 'Local daemon' })
const dialog = HtmlLocator.role('dialog', { name: 'Stop the local daemon?' })

beforeEach(() => {
	desktop.setDaemonManagement.mockReset().mockResolvedValue(undefined)
	useSettingsStore.setState({ localDaemonEnabled: true })
	useLocalDaemonPolicyStore.setState({ stopStatus: 'idle' })
})

afterEach(async () => {
	await whenLocalDaemonPolicySettled()
	expect(scopeManager.getStack()).toHaveLength(0)
})

it.layer(TestHost.layer())('local daemon setting (port)', (it) => {
	it.effect('describes what turning it off does', () =>
		Effect.gen(function* () {
			const play = yield* HtmlPlay.make(LocalDaemonSetting, {})
			yield* play
				.expect(toggle)
				.toHaveAttribute('aria-describedby', 'local-daemon-description local-daemon-warning')
			yield* play
				.expect(Locator.text('Run sessions on this device. Turn off to use remote hosts only.'))
				.toExist()
			yield* play
				.expect(
					Locator.text(
						'Turning this off interrupts sessions on this device. You need an online host to run sessions.',
					),
				)
				.toExist()
		}),
	)

	it.effect('cancel leaves the setting and the daemon alone', () =>
		Effect.gen(function* () {
			const play = yield* HtmlPlay.make(LocalDaemonSetting, {})
			yield* play.click(toggle)
			yield* play.expect(dialog).toExist()
			yield* play.click(HtmlLocator.role('button', { name: /Cancel/ }))

			expect(useSettingsStore.getState().localDaemonEnabled).toBe(true)
			expect(desktop.setDaemonManagement).not.toHaveBeenCalled()
			yield* play.expect(toggle).toHaveAttribute('aria-checked', 'true')
		}),
	)

	it.effect('confirming stops the daemon and turns the setting off', () =>
		Effect.gen(function* () {
			const play = yield* HtmlPlay.make(LocalDaemonSetting, {})
			yield* play.click(toggle)
			yield* play.click(HtmlLocator.role('button', { name: /Stop daemon/ }))
			yield* Effect.promise(() => whenLocalDaemonPolicySettled())

			expect(desktop.setDaemonManagement).toHaveBeenCalledWith(false)
			expect(useSettingsStore.getState().localDaemonEnabled).toBe(false)
			yield* play.expect(toggle).toHaveAttribute('aria-checked', 'false')
			yield* play.expect(dialog).toBeAbsent()
		}),
	)

	it.effect('a failed stop keeps the setting off and offers a retry', () =>
		Effect.gen(function* () {
			desktop.setDaemonManagement.mockRejectedValueOnce(new Error('Failed to stop every local daemon'))
			const play = yield* HtmlPlay.make(LocalDaemonSetting, {})
			yield* play.click(toggle)
			yield* play.click(HtmlLocator.role('button', { name: /Stop daemon/ }))
			yield* Effect.promise(() => whenLocalDaemonPolicySettled())

			yield* play.expect(HtmlLocator.role('alert')).toHaveText(/Could not stop the local daemon/)
			yield* play.expect(toggle).toHaveAttribute('aria-checked', 'false')

			yield* play.click(HtmlLocator.role('button', { name: 'Retry' }))
			yield* Effect.promise(() => whenLocalDaemonPolicySettled())
			expect(desktop.setDaemonManagement).toHaveBeenCalledTimes(2)
			yield* play.expect(HtmlLocator.role('alert')).toBeAbsent()
		}),
	)

	it.effect('turning it back on needs no confirmation', () =>
		Effect.gen(function* () {
			useSettingsStore.setState({ localDaemonEnabled: false })
			const play = yield* HtmlPlay.make(LocalDaemonSetting, {})
			yield* play.click(toggle)
			yield* Effect.promise(() => whenLocalDaemonPolicySettled())

			yield* play.expect(dialog).toBeAbsent()
			expect(desktop.setDaemonManagement).toHaveBeenCalledWith(true)
			expect(useSettingsStore.getState().localDaemonEnabled).toBe(true)
		}),
	)
})
