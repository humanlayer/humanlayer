import { Component } from '@effect/ui'
import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'

import {
	ReconcileArtifactSelection,
	reconcileArtifactSelection,
	SessionArtifactReconciler,
} from './SessionArtifactReconciler.ui'
import { SessionFocusSync } from './SessionFocusSync.ui'

it('focus sync: holds the visible session in the focus store, keyed on the session id', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(SessionFocusSync, { sessionId: 'a' })
			expect(s.subscriptions.map((key) => key.split(':')[0])).toEqual(['focused-session'])
			expect(s.subscriptions[0]).toContain('a')
		}).pipe(Effect.scoped),
	))

it('artifact reconciler: runs once at start with the props it was mounted with', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(SessionArtifactReconciler, {
				sidebarTab: 'artifacts',
				savedArtifactId: 'artifact-1',
			})
			s.expectExact(ReconcileArtifactSelection)
			s.resolve(ReconcileArtifactSelection, Component.noop)
		}).pipe(Effect.scoped),
	))

const select = (id: string | null) => useArtifactViewerStore.setState({ selectedArtifactId: id })
const selected = () => useArtifactViewerStore.getState().selectedArtifactId

it('artifact reconciler: restores the saved artifact on the artifacts tab, and clears a stale one otherwise', async () => {
	select('stale')
	await Effect.runPromise(reconcileArtifactSelection({ sidebarTab: 'artifacts', savedArtifactId: 'saved' }))
	expect(selected()).toBe('saved')
	await Effect.runPromise(reconcileArtifactSelection({ sidebarTab: 'diffs', savedArtifactId: 'saved' }))
	expect(selected()).toBeNull()
	select('stale')
	await Effect.runPromise(reconcileArtifactSelection({ sidebarTab: 'artifacts', savedArtifactId: null }))
	expect(selected()).toBeNull()
})

it('artifact reconciler: leaves the selection to a deep link', async () => {
	select('deep')
	await Effect.runPromise(
		reconcileArtifactSelection({ deepLinkArtifactId: 'deep', sidebarTab: 'artifacts', savedArtifactId: 'saved' }),
	)
	expect(selected()).toBe('deep')
})
