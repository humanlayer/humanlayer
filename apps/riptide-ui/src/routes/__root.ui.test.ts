import { Component } from '@effect/ui'
import { HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { MountReact } from '@humanlayer/ui/effect-ui/react-mount'
import { Effect, type Scope } from 'effect'
import { beforeAll, it } from 'vitest'

import { RouterBridge } from '@/effect-ui/bridge-keys'

import { InitializeDefaultEditorFromEnv, renderToaster, RootLayout } from './__root.ui'

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

beforeAll(() => {
	// SAFETY: the root only reads the location and the matches.
	const router = {
		state: { location: { pathname: '/sessions', search: {} }, matches: [] },
		subscribe: () => () => undefined,
	} as never
	stageBridge(RouterBridge, router)
})

it('starts the editor default and hosts the toaster, around the page', () =>
	run(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(RootLayout, {}, { slots: (h) => ({ outlet: h.p('page') }) })
			s.expectExact(InitializeDefaultEditorFromEnv)
				.resolve(InitializeDefaultEditorFromEnv, Component.noop)
				.expectMount(MountReact({ render: renderToaster }))
				.expect(Locator.text('page'))
				.toExist()
		}),
	))
