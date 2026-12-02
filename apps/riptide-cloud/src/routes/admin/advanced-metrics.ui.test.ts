import { Html, HtmlServer } from '@effect/ui/html'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { AuthBridge, RouterBridge } from '@/effect-ui/bridge-keys'

import { AdvancedMetricsRoute } from './advanced-metrics.ui'

const Demo = Html.component({
	name: 'AdvancedMetricsRouteDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => AdvancedMetricsRoute(h, { props: {} }),
})

const render = () => Effect.runPromise(HtmlServer.renderToHtml(Demo, {}).pipe(Effect.map(({ html }) => html)))

const stage = (auth: { isLoading: boolean; roles: string[] }) => {
	// SAFETY: the page only reads `isLoading` and `roles` from the auth value.
	stageBridge(AuthBridge, auth as never)
	// SAFETY: the page only reads `state.location.search` from the router.
	stageBridge(RouterBridge, { state: { location: { search: {} } } } as never)
}

it('draws nothing while auth loads', async () => {
	stage({ isLoading: true, roles: ['admin'] })
	expect(await render()).not.toContain('Advanced Metrics')
})

it('draws nothing until the viewer is known to be in the audience', async () => {
	stage({ isLoading: false, roles: ['admin'] })
	expect(await render()).not.toContain('Advanced Metrics')
})
