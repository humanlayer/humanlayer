import { Html, HtmlServer } from '@effect/ui/html'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { AuthBridge, RouterBridge } from '@/effect-ui/bridge-keys'

import { AdminUsersRoute } from './users.ui'

const Demo = Html.component({
	name: 'AdminUsersRouteDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => AdminUsersRoute(h, { props: {} }),
})

const render = () => Effect.runPromise(HtmlServer.renderToHtml(Demo, {}).pipe(Effect.map(({ html }) => html)))

const stage = (auth: { isLoading: boolean; roles: string[] }) => {
	// SAFETY: the page only reads `isLoading` and `roles` from the auth value.
	stageBridge(AuthBridge, auth as never)
	// SAFETY: the page only reads `state.location.search` from the router.
	stageBridge(RouterBridge, { state: { location: { search: {} } } } as never)
}

it('draws nothing while auth loads or for a non-admin', async () => {
	stage({ isLoading: true, roles: ['admin'] })
	expect(await render()).not.toContain('p-6 space-y-6')
	stage({ isLoading: false, roles: ['member'] })
	expect(await render()).not.toContain('p-6 space-y-6')
})

it('draws the members grid for an admin, without a details column', async () => {
	stage({ isLoading: false, roles: ['admin'] })
	const html = await render()
	expect(html).toContain('lg:col-span-3')
	expect(html).not.toContain('lg:col-span-1')
})
