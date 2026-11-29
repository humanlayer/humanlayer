import { HtmlLocator, HtmlPlay } from '@effect/ui/html/testing'
import { TestHost } from '@effect/ui/testing'
import { it } from '@effect/vitest'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { RegisteredRouter } from '@tanstack/react-router'
import { Effect } from 'effect'
import { afterEach, beforeEach, expect, vi } from 'vitest'

import { RouterBridge } from '@/effect-ui/bridge-keys'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { BetaBanner } from './BetaBanner.ui'

const reset = () =>
	useSettingsStore.setState({ minimalistUiEnabled: true, minimalistBannersDismissed: { beta: false, tryIt: false } })

beforeEach(() => {
	reset()
	const router = { state: { location: { pathname: '/', search: {} } }, navigate: vi.fn(() => Promise.resolve()) }
	// SAFETY: the port reads only `state.location` and calls `navigate`, which the stand-in has.
	stageBridge(RouterBridge, router as unknown as RegisteredRouter)
})
afterEach(reset)

const switchBack = HtmlLocator.role('button', { name: 'Switch back to the old UI' })
const dismiss = HtmlLocator.role('button', { name: 'Dismiss beta banner' })

it.layer(TestHost.layer())('minimalist beta banner (port)', (it) => {
	it.effect('switches back to the standard UI', () =>
		Effect.gen(function* () {
			const play = yield* HtmlPlay.make(BetaBanner, {})
			yield* play.click(switchBack)
			expect(useSettingsStore.getState().minimalistUiEnabled).toBe(false)
		}),
	)

	it.effect('dismisses itself without touching the try-it banner', () =>
		Effect.gen(function* () {
			const play = yield* HtmlPlay.make(BetaBanner, {})
			yield* play.expect(HtmlLocator.role('status')).toExist()
			yield* play.click(dismiss)
			expect(useSettingsStore.getState().minimalistBannersDismissed).toEqual({ beta: true, tryIt: false })
			yield* play.expect(switchBack).toBeAbsent()
		}),
	)
})
