import { Html, HtmlServer } from '@effect/ui/html'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { RouterBridge } from '@/effect-ui/bridge-keys'

import { InstallRoute } from './install.ui'

const Demo = Html.component({
	name: 'InstallRouteDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => InstallRoute(h, { props: {} }),
})

const render = () => Effect.runPromise(HtmlServer.renderToHtml(Demo, {}).pipe(Effect.map(({ html }) => html)))

it('draws the install command, the video lightboxes and the sign out button', async () => {
	const router = {
		buildLocation: () => ({ href: '/organizations/select' }),
		history: { createHref: (href: string) => href },
	}
	// SAFETY: the page only reads `buildLocation` and `history.createHref` from the router.
	stageBridge(RouterBridge, router as never)
	const html = await render()
	expect(html).toContain('brew install --cask humanlayer/humanlayer/')
	expect(html).toContain('Download for Mac')
	expect(html).toContain('Start here')
	expect(html).toContain('href="/organizations/select"')
	expect(html).toContain('Sign Out')
})
