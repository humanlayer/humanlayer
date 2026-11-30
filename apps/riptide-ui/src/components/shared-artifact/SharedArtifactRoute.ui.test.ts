import { HtmlScene } from '@effect/ui/html/testing'
import { Locator, Story } from '@effect/ui/testing'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, type Scope } from 'effect'
import { beforeEach, describe, expect, it } from 'vitest'

import { ApiBridge } from '@/effect-ui/bridge-keys'

import { GuestEvent, makeReviewControls, SharedArtifactRoute } from './SharedArtifactRoute.ui'

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

const props = { artifactId: 'artifact-1', shareKey: 'share' }

// SAFETY: the page reads only `isLoading`, `isError` and `data` of the query result, which these stand-ins have.
const resolved = (result: { isLoading: boolean; isError: boolean; data?: unknown }) => result as never

describe('shared artifact route', () => {
	it('follows the auth bridge and the resolution query through two subscriptions', () =>
		run(
			Effect.gen(function* () {
				const s = yield* Story.make(SharedArtifactRoute, props)
				expect(s.subscriptions.map((key) => key.split(':')[0])).toEqual(['auth', 'resolution'])
				expect(s.model.resolution).toBeNull()
			}),
		))

	it('shows the loading page while the viewer is still being identified', () =>
		run(
			Effect.gen(function* () {
				const s = (yield* HtmlScene.make(SharedArtifactRoute, props)).given({
					isAuthLoading: true,
					userId: null,
					resolution: resolved({ isLoading: false, isError: true }),
				})
				s.expect(Locator.text('Shared artifact unavailable')).toBeAbsent()
			}),
		))

	it('shows the unavailable page when the link did not resolve', () =>
		run(
			Effect.gen(function* () {
				const s = (yield* HtmlScene.make(SharedArtifactRoute, props)).given({
					isAuthLoading: false,
					userId: null,
					resolution: resolved({ isLoading: false, isError: true }),
				})
				s.expect(Locator.text('Shared artifact unavailable')).toHaveText('Shared artifact unavailable')
			}),
		))
})

describe('guest identity requests', () => {
	beforeEach(() => {
		// SAFETY: the write reads only `client` of the API, and the identity request is settled before it is used.
		stageBridge(ApiBridge, { client: {} } as never)
	})
	const make = () =>
		makeReviewControls({
			artifactId: 'artifact-1',
			shareKey: 'share',
			commentsCollection: { utils: { awaitTxId: () => Promise.resolve() } },
			identity: null,
			storageKey: 'key',
		})
	const reply = { id: 'c1', artifactId: 'artifact-1', rootCommentId: 'root', contentText: 'Hello' }

	it('opens the dialog for a guest with no identity, and a cancelled dialog rejects the write', async () => {
		const controls = make()
		const events: GuestEvent[] = []
		controls.listeners.add((event) => events.push(event))
		const write = controls.mutations.persistence.createReply(reply)
		await Promise.resolve()
		expect(events).toEqual([GuestEvent.RequestedDialog()])
		controls.prompt.cancel()
		await expect(write).rejects.toMatchObject({ name: 'AbortError' })
	})
})
