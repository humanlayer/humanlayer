import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { Effect, type Scope } from 'effect'
import { it } from 'vitest'

import { WiredSidebarTaskTree } from './WiredSidebarTaskTree.ui'

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

it('draws the header, the loading rows and the footer while the tree loads', () =>
	run(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(WiredSidebarTaskTree, {})
			s.expect(Locator.text('Loading tasks'))
				.toExist()
				.expect(HtmlLocator.role('button', { name: 'Create Task' }))
				.toExist()
				.expect(Locator.text('Labels'))
				.toExist()
		}),
	))
