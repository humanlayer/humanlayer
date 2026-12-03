import { Component } from '@effect/ui'
import { Story } from '@effect/ui/testing'
import { Effect, type Scope } from 'effect'
import { expect, it } from 'vitest'

import { ArtifactsRoute, ArtifactsRouteMessage, RedirectToHome } from './artifacts.page'

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

it('draws nothing until the layout setting is known', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(ArtifactsRoute, {})
			expect(s.model.minimalist).toBeNull()
			expect(s.pending).toHaveLength(0)
		}),
	))

it('keeps the list in the minimalist interface', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(ArtifactsRoute, {})
			s.send(ArtifactsRouteMessage.ChangedMinimalistLayout({ minimalist: true }))
			expect(s.model.minimalist).toBe(true)
			expect(s.pending).toHaveLength(0)
		}),
	))

it('sends the standard interface home', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(ArtifactsRoute, {})
			s.send(ArtifactsRouteMessage.ChangedMinimalistLayout({ minimalist: false }))
				.expectExact(RedirectToHome)
				.resolve(RedirectToHome, Component.noop)
		}),
	))
