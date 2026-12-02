import { Html, HtmlServer } from '@effect/ui/html'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { AuthBridge, RouterBridge } from '@/effect-ui/bridge-keys'

import { OrganizationsJoinRoute } from './join.ui'

const Demo = Html.component({
	name: 'OrganizationsJoinRouteDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => OrganizationsJoinRoute(h, { props: {} }),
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

it('draws the loading state, and the home link only when an organization is set', async () => {
	const withOrganization = await render({ organizationId: 'org_1', user: { email: 'a@b.c' } })
	expect(withOrganization).toContain('Pending Invitations')
	expect(withOrganization).toContain('Go Home')
	const withoutOrganization = await render({ organizationId: undefined, user: { email: 'a@b.c' } })
	expect(withoutOrganization).not.toContain('Go Home')
})
