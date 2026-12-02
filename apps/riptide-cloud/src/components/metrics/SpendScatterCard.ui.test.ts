import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { SpendScatterCard, SpendScatterCardEvents } from './SpendScatterCard.ui'

const props = {
	range: { from: '2025-08-04', to: '2025-08-31', bucket: 'week' as const },
	lens: 'kloc' as const,
	models: ['opus'],
}

it('toggles the highlighted contributor on a point click and ignores a point with no id', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(SpendScatterCard, props)
			s.send({ _tag: 'PickedPoint', point: { x: 1, y: 2, label: 'a', id: 'user_a' } })
			expect(s.model.highlightedUserId).toBe('user_a')
			s.send({ _tag: 'PickedPoint', point: { x: 1, y: 2, label: 'x' } })
			expect(s.model.highlightedUserId).toBe('user_a')
			s.send({ _tag: 'PickedPoint', point: { x: 1, y: 2, label: 'a', id: 'user_a' } })
			expect(s.model.highlightedUserId).toBeNull()
		}).pipe(Effect.scoped),
	))

it('sends the whole filter set up when one dropdown changes', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(SpendScatterCard, props)
			s.send({ _tag: 'PickedRepos', repos: ['humanlayer'] })
			s.emitted(SpendScatterCardEvents.RequestedFilters({ models: ['opus'], agents: [], repos: ['humanlayer'] }))
		}).pipe(Effect.scoped),
	))

it('declares the lens subscription and no frame loop until a tween is running', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(SpendScatterCard, props)
			expect(s.model.transition.tween).toBeNull()
			expect(s.subscriptions.length).toBeGreaterThan(0)
		}).pipe(Effect.scoped),
	))
