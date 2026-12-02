import { Html, HtmlServer } from '@effect/ui/html'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { RouterBridge } from '@/effect-ui/bridge-keys'

import { ConnectProviderRoute } from './$provider.ui'

const Demo = Html.component({
	name: 'ConnectProviderRouteDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => ConnectProviderRoute(h, { props: {} }),
})

const renderAt = (provider: string, search: Record<string, string>) => {
	const router = { state: { matches: [{ params: { provider }, search }] } }
	// SAFETY: the page only reads `state.matches` from the router while it renders.
	stageBridge(RouterBridge, router as never)
	return Effect.runPromise(HtmlServer.renderToHtml(Demo, {}).pipe(Effect.map(({ html }) => html)))
}

it('draws the result copy for a known provider', async () => {
	const html = await renderAt('linear', { status: 'connected', client: 'native' })
	expect(html).toContain('Linear Connected')
	expect(html).toContain('Back to HumanLayer')
})

it('draws the unknown integration card for another provider', async () => {
	const html = await renderAt('github', { status: 'connected', client: 'cloud' })
	expect(html).toContain('Unknown Integration')
	expect(html).toContain('There is no "github" integration to connect.')
})
