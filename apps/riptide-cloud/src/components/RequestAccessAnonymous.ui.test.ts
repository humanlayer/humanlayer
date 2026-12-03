import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import type { ArtifactInfoInaccessible } from '@/components/RequestAccessScreen.ui'

import { InvitationPendingScreen } from './InvitationPendingScreen.ui'
import { RequestAccessAnonymous } from './RequestAccessAnonymous.ui'

// SAFETY: the views read only organizationName and domain.
const lookup = { organizationName: 'Acme', domain: null } as ArtifactInfoInaccessible

const Pending = Html.component({ name: 'PendingDemo', model: Schema.Struct({}), message: Schema.Never }).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => InvitationPendingScreen(h, { lookup }),
})

const Anonymous = Html.component({ name: 'AnonymousDemo', model: Schema.Struct({}), message: Schema.Never }).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		RequestAccessAnonymous(h, {
			props: { artifactId: 'a/b', lookup, errorMessage: 'Nope' },
			onEmit: { RequestedAccess: () => undefined },
		}),
})

const render = (component: typeof Pending | typeof Anonymous) =>
	Effect.runPromise(HtmlServer.renderToHtml(component, {}).pipe(Effect.map(({ html }) => html)))

it('tells an invited visitor to check their email', async () => {
	const html = await render(Pending)
	expect(html).toContain('Check Your Email')
	expect(html).toContain("You've been invited to Acme.")
	expect(html).toContain('href="/auth/signin"')
})

it('links sign in back to the artifact and shows the request error', async () => {
	const html = await render(Anonymous)
	expect(html).toContain('href="/auth/signin?returnTo=%2Fartifacts%2Fa%2Fb"')
	expect(html).toContain('Nope')
	expect(html).toContain('Request access')
})
