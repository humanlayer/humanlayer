import { Html, HtmlServer } from '@effect/ui/html'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { AuthBridge, RouterBridge } from '@/effect-ui/bridge-keys'

import { AdminInvitationsRoute } from './invitations.ui'

const Demo = Html.component({
	name: 'AdminInvitationsRouteDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => AdminInvitationsRoute(h, { props: {} }),
})

const render = () => Effect.runPromise(HtmlServer.renderToHtml(Demo, {}).pipe(Effect.map(({ html }) => html)))

const stage = (auth: { isLoading: boolean; roles: string[] }, search: Record<string, unknown>) => {
	// SAFETY: the page only reads `isLoading` and `roles` from the auth value.
	stageBridge(AuthBridge, auth as never)
	// SAFETY: the page only reads `state.location.search` from the router.
	stageBridge(RouterBridge, { state: { location: { search } } } as never)
}

it('draws nothing while auth loads or for a non-admin', async () => {
	stage({ isLoading: true, roles: ['admin'] }, {})
	expect(await render()).not.toContain('p-6 space-y-6')
	stage({ isLoading: false, roles: ['member'] }, {})
	expect(await render()).not.toContain('p-6 space-y-6')
})

it('draws the cards for an admin, with the dialog closed', async () => {
	stage({ isLoading: false, roles: ['admin'] }, {})
	const html = await render()
	expect(html).toContain('p-6 space-y-6')
	expect(html).not.toContain('Send Invitation')
})

it('opens the invite dialog from the invite search param', async () => {
	stage({ isLoading: false, roles: ['admin'] }, { invite: 'a@b.co' })
	const html = await render()
	expect(html).toContain('Send Invitation')
	expect(html).toContain('a@b.co')
})
