import { Html, HtmlServer } from '@effect/ui/html'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { RouterBridge } from '@/effect-ui/bridge-keys'

import { TasksTaskIdArtifactsRoute } from './artifacts.ui'

const Demo = Html.component({
	name: 'TasksTaskIdArtifactsRouteDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => TasksTaskIdArtifactsRoute(h, { props: {} }),
})

it('draws the loading state before the artifacts arrive', async () => {
	// SAFETY: the page only reads `state.matches` from the router.
	stageBridge(RouterBridge, { state: { matches: [{ params: { taskId: 't1' } }] } } as never)
	const { html } = await Effect.runPromise(HtmlServer.renderToHtml(Demo, {}))
	expect(html).toContain('Loading artifacts...')
})
