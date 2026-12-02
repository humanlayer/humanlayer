import { Html, HtmlServer } from '@effect/ui/html'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { RouterBridge } from '@/effect-ui/bridge-keys'

import { DeepSessionsSessionIdRoute } from './$sessionId.ui'

const Demo = Html.component({
	name: 'DeepSessionsSessionIdRouteDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => DeepSessionsSessionIdRoute(h, { props: {} }),
})

it('draws the opening card while the deep link is attempted', async () => {
	// SAFETY: the page only reads `state.matches` from the router.
	stageBridge(RouterBridge, { state: { matches: [{ params: { sessionId: 's1' } }] } } as never)
	const { html } = await Effect.runPromise(HtmlServer.renderToHtml(Demo, {}))
	expect(html).toContain('Opening in HumanLayer...')
})
