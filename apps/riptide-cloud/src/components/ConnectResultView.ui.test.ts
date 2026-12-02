import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { ConnectResultView } from './ConnectResultView.ui'

const Demo = Html.component({
	name: 'ConnectResultViewDemo',
	props: Schema.Struct({
		client: Schema.Literals(['native', 'web']),
		status: Schema.Literals(['connected', 'access_denied', 'auth_failed', 'invalid_link', 'unavailable']),
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		ConnectResultView(h, {
			provider: 'linear',
			status: h.props.status,
			client: h.props.client,
			onBackToApp: () => undefined,
		}),
})

const render = (props: {
	client: 'native' | 'web'
	status: 'connected' | 'access_denied' | 'auth_failed' | 'invalid_link' | 'unavailable'
}) => Effect.runPromise(HtmlServer.renderToHtml(Demo, props).pipe(Effect.map(({ html }) => html)))

it('leads with the desktop button for a native client, and with settings otherwise', async () => {
	const native = await render({ client: 'native', status: 'connected' })
	expect(native.indexOf('Back to HumanLayer')).toBeLessThan(native.indexOf('Back to settings'))
	const web = await render({ client: 'web', status: 'connected' })
	expect(web.indexOf('Back to settings')).toBeLessThan(web.indexOf('Back to HumanLayer'))
	expect(web).toContain('href="/settings"')
})

it('draws the copy for each status', async () => {
	expect(await render({ client: 'web', status: 'connected' })).toContain('Linear Connected')
	expect(await render({ client: 'web', status: 'access_denied' })).toContain('Linear Not Connected')
	expect(await render({ client: 'web', status: 'auth_failed' })).toContain('Linear Connection Failed')
	expect(await render({ client: 'web', status: 'invalid_link' })).toContain('Link Expired')
	expect(await render({ client: 'web', status: 'unavailable' })).toContain('Something Went Wrong')
})
