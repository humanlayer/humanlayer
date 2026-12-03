import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import type { ArtifactInfoInaccessible } from '@/components/RequestAccessScreen.ui'

import { RequestPendingScreenView } from './RequestPendingScreen.ui'

// SAFETY: the view reads only organizationName and lastRequestedAt.
const lookup = { organizationName: 'Acme', lastRequestedAt: null } as ArtifactInfoInaccessible

const Demo = (variant: 'logged-in' | 'anonymous', email: string | undefined, retryAfter?: string) =>
	Html.component({ name: `PendingDemo-${variant}`, model: Schema.Struct({}), message: Schema.Never }).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) => RequestPendingScreenView(h, { lookup, variant, email, retryAfter, errorMessage: 'Broke' }),
	})

const render = (component: ReturnType<typeof Demo>) =>
	Effect.runPromise(HtmlServer.renderToHtml(component, {}).pipe(Effect.map(({ html }) => html)))

it('tells a signed-in visitor they already asked, and offers to ask again', async () => {
	const html = await render(Demo('logged-in', 'me@acme.test'))
	expect(html).toContain("You've already requested access")
	expect(html).toContain('Request Again')
	expect(html).toContain('This will send another notification to all admins')
	expect(html).toContain('Logged in as ')
	expect(html).toContain('Just now')
	expect(html).toContain('Broke')
})

it('shows an anonymous visitor where the invite will go, with the request again button disabled', async () => {
	const html = await render(Demo('anonymous', 'me@acme.test'))
	expect(html).toContain('check your inbox for ')
	expect(html).toContain('me@acme.test')
	expect(html).toContain('You can re-request once per day.')
	expect(html).toContain('href="/auth/signin"')
	expect(html).toContain('disabled')
})

it('hints how long until the next request', async () => {
	const later = new Date(Date.now() + 3 * 3_600_000).toISOString()
	const html = await render(Demo('logged-in', undefined, later))
	expect(html).toContain('You can re-request once per day - try again in')
})
