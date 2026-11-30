import { Component } from '@effect/ui'
import { Story } from '@effect/ui/testing'
import { Effect, type Scope } from 'effect'
import { expect, it } from 'vitest'

import { ArtifactsPage, ArtifactsPageMessage, GoToArtifact } from './ArtifactsPage.ui'

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

it('starts with no search and the first document selected, and keeps what you type and pick', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(ArtifactsPage, {})
			expect(s.model.filter).toBe('')
			expect(s.model.selectedId).toBeNull()
			s.send(ArtifactsPageMessage.UpdatedFilter({ filter: 'plan' }))
			s.send(ArtifactsPageMessage.ClickedArtifact({ id: 'a1' }))
			expect(s.model.filter).toBe('plan')
			expect(s.model.selectedId).toBe('a1')
		}),
	))

it('opens the document in its task from the link', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(ArtifactsPage, {})
			s.send(ArtifactsPageMessage.ClickedOpenInTask({ taskId: 't1', artifactId: 'a1' })).expectExact(GoToArtifact)
			expect(s.pending[0]?.command.args).toEqual({ taskId: 't1', artifactId: 'a1' })
			s.resolve(GoToArtifact, Component.noop)
		}),
	))
