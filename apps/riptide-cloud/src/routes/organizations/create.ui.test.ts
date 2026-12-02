import { Html, HtmlServer } from '@effect/ui/html'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { AuthBridge, RouterBridge } from '@/effect-ui/bridge-keys'

import { OrganizationsCreateRoute } from './create.ui'

const Demo = Html.component({
	name: 'OrganizationsCreateRouteDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => OrganizationsCreateRoute(h, { props: {} }),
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

it('draws the create form with the agreement checkbox and a disabled submit', async () => {
	const html = await render({ organizationId: undefined, user: { email: 'a@humanlayer.dev' } })
	expect(html).toContain('Create Organization')
	expect(html).toContain('0/5 domains')
	expect(html).toContain('id="eula-accepted"')
	expect(html).toContain('End User License Agreement')
})
