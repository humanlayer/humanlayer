import { Html, HtmlServer } from '@effect/ui/html'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { AuthBridge, RouterBridge } from '@/effect-ui/bridge-keys'

import { OrganizationsSelectRoute } from './select.ui'

const Demo = Html.component({
	name: 'OrganizationsSelectRouteDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => OrganizationsSelectRoute(h, { props: {} }),
})

const render = (auth: object) => {
	const router = {
		buildLocation: () => ({ href: '/' }),
		history: { createHref: (href: string) => href },
	}
	// SAFETY: the page only reads `organizationId` and `user` from auth.
	stageBridge(AuthBridge, auth as never)
	// SAFETY: the page only reads `buildLocation` and `history.createHref` from the router.
	stageBridge(RouterBridge, router as never)
	return Effect.runPromise(HtmlServer.renderToHtml(Demo, {}).pipe(Effect.map(({ html }) => html)))
}

it('draws the loading animation before the organizations arrive', async () => {
	const html = await render({ organizationId: 'org_1', user: { email: 'a@b.c' } })
	expect(html).not.toContain('Select Organization')
	expect(html).toContain('h-screen')
})
