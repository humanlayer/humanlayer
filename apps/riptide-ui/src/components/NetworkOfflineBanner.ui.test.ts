import { HtmlLocator, HtmlPlay } from '@effect/ui/html/testing'
import { TestHost } from '@effect/ui/testing'
import { it } from '@effect/vitest'
import { Effect } from 'effect'
import { afterEach, expect, vi } from 'vitest'

import { NetworkOfflineBanner } from './NetworkOfflineBanner.ui'

const alert = HtmlLocator.role('alert')

afterEach(() => {
	vi.restoreAllMocks()
})

it.layer(TestHost.layer())('network offline banner (port)', (it) => {
	it.effect('draws nothing while online', () =>
		Effect.gen(function* () {
			vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true)
			const play = yield* HtmlPlay.make(NetworkOfflineBanner, {})
			yield* play.expect(alert).toBeAbsent()
		}),
	)

	it.effect('shows the alert while offline and follows the window events', () =>
		Effect.gen(function* () {
			const onLine = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
			const play = yield* HtmlPlay.make(NetworkOfflineBanner, {})
			yield* play
				.expect(alert)
				.toHaveText('Network offline: sync is unavailable and will resume when your connection is online.')
			onLine.mockReturnValue(true)
			window.dispatchEvent(new Event('online'))
			yield* play.expect(alert).toBeAbsent()
			expect(onLine).toHaveBeenCalled()
		}),
	)
})
