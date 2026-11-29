import { HtmlLocator, HtmlPlay } from '@effect/ui/html/testing'
import { TestHost } from '@effect/ui/testing'
import { it } from '@effect/vitest'
import { Effect } from 'effect'
import { afterEach, beforeEach, expect } from 'vitest'

import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { MinimalistUiSetting } from './MinimalistUiSetting.ui'

const toggle = HtmlLocator.role('switch', { name: 'Minimalist interface' })

beforeEach(() => {
	useSettingsStore.setState({ minimalistUiEnabled: false })
})

afterEach(() => {
	useSettingsStore.setState({ minimalistUiEnabled: false })
})

it.layer(TestHost.layer())('minimalist interface experiment (port)', (it) => {
	it.effect('starts from the stored value and turns on and off from the same switch', () =>
		Effect.gen(function* () {
			const play = yield* HtmlPlay.make(MinimalistUiSetting, {})
			yield* play.expect(toggle).toHaveAttribute('aria-checked', 'false')
			yield* play.click(toggle)
			expect(useSettingsStore.getState().minimalistUiEnabled).toBe(true)
			yield* play.expect(toggle).toHaveAttribute('aria-checked', 'true')
			yield* play.click(toggle)
			expect(useSettingsStore.getState().minimalistUiEnabled).toBe(false)
			yield* play.expect(toggle).toHaveAttribute('aria-checked', 'false')
		}),
	)

	it.effect('follows a change made elsewhere in the store', () =>
		Effect.gen(function* () {
			const play = yield* HtmlPlay.make(MinimalistUiSetting, {})
			useSettingsStore.getState().setMinimalistUiEnabled(true)
			yield* play.expect(toggle).toHaveAttribute('aria-checked', 'true')
		}),
	)
})
