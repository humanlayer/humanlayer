import { HtmlPlay } from '@effect/ui/html/testing'
import { TestHost } from '@effect/ui/testing'
import { it } from '@effect/vitest'
import { Effect } from 'effect'
import { afterEach, beforeEach, expect } from 'vitest'

import { FOCUSED_AREAS } from '@/hooks/stores/focus-areas'
import { useFocusStore } from '@/hooks/stores/focusStore'

import { KeyboardAreaArbiter } from './KeyboardAreaArbiter.ui'

const area = (name: string) => {
	const element = document.createElement('div')
	element.dataset.focusArea = name
	document.body.append(element)
	return element
}

beforeEach(() => {
	useFocusStore.setState({ focusedArea: FOCUSED_AREAS.MAIN })
})

afterEach(() => {
	document.body.replaceChildren()
})

it.layer(TestHost.layer())('keyboard area arbiter (port)', (it) => {
	it.effect('claims the area a pointer press lands in', () =>
		Effect.gen(function* () {
			yield* HtmlPlay.make(KeyboardAreaArbiter, {})
			yield* TestHost.settle
			area(FOCUSED_AREAS.RIGHT_PANE).dispatchEvent(new Event('pointerdown', { bubbles: true }))
			expect(useFocusStore.getState().focusedArea).toBe(FOCUSED_AREAS.RIGHT_PANE)
			area(FOCUSED_AREAS.LEFT_NAV).dispatchEvent(new Event('pointerdown', { bubbles: true }))
			expect(useFocusStore.getState().focusedArea).toBe(FOCUSED_AREAS.LEFT_NAV)
		}),
	)

	it.effect('moves to the right pane on a wheel over it', () =>
		Effect.gen(function* () {
			yield* HtmlPlay.make(KeyboardAreaArbiter, {})
			yield* TestHost.settle
			area(FOCUSED_AREAS.RIGHT_PANE).dispatchEvent(new Event('wheel', { bubbles: true }))
			expect(useFocusStore.getState().focusedArea).toBe(FOCUSED_AREAS.RIGHT_PANE)
		}),
	)
})
