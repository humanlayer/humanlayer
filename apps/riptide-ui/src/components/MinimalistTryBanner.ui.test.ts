import { HtmlLocator, HtmlPlay } from '@effect/ui/html/testing'
import { TestHost } from '@effect/ui/testing'
import { it } from '@effect/vitest'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { RegisteredRouter } from '@tanstack/react-router'
import { Effect } from 'effect'
import { afterEach, beforeEach, expect, vi } from 'vitest'

import { RouterBridge } from '@/effect-ui/bridge-keys'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { MinimalistTryBanner } from './MinimalistTryBanner.ui'

const reset = () =>
	useSettingsStore.setState({ minimalistUiEnabled: false, minimalistBannersDismissed: { beta: false, tryIt: false } })

beforeEach(() => {
	reset()
	const router = { state: { location: { pathname: '/', search: {} } }, navigate: vi.fn(() => Promise.resolve()) }
	// SAFETY: the port reads only `state.location` and calls `navigate`, which the stand-in has.
	stageBridge(RouterBridge, router as unknown as RegisteredRouter)
})
afterEach(reset)

const tryIt = HtmlLocator.role('button', { name: 'Try it now' })
const dismiss = HtmlLocator.role('button', { name: 'Dismiss minimalist UI banner' })

it.layer(TestHost.layer())('minimalist try-it banner (port)', (it) => {
	it.effect('turns the minimalist UI on from the standard banner', () =>
		Effect.gen(function* () {
			const play = yield* HtmlPlay.make(MinimalistTryBanner, {})
			yield* play.click(tryIt)
			expect(useSettingsStore.getState().minimalistUiEnabled).toBe(true)
		}),
	)

	it.effect('dismisses itself without touching the beta banner', () =>
		Effect.gen(function* () {
			const play = yield* HtmlPlay.make(MinimalistTryBanner, {})
			yield* play.expect(HtmlLocator.role('status')).toExist()
			yield* play.click(dismiss)
			expect(useSettingsStore.getState().minimalistBannersDismissed).toEqual({ beta: false, tryIt: true })
			yield* play.expect(tryIt).toBeAbsent()
		}),
	)
})
