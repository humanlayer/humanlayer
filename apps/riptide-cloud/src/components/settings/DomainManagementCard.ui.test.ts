import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { DomainManagementCard } from './DomainManagementCard.ui'

const render = (domains: ReadonlyArray<{ domain: string; state: string }>) =>
	Effect.runPromise(
		HtmlServer.renderToHtml(DomainManagementCard, {
			domains,
			isAddingDomain: false,
			isRemovingDomain: false,
			isVerifyingDomain: false,
		}).pipe(Effect.map(({ html }) => html)),
	)

it('invites the first domain when there are none', async () => {
	const html = await render([])
	expect(html).toContain('No domains configured. Add your first domain to enable SSO.')
	expect(html).toContain('Add Domain')
})

it('shows the count, status badges and a verify button only for pending domains', async () => {
	const html = await render([
		{ domain: 'a.com', state: 'verified' },
		{ domain: 'b.com', state: 'pending' },
	])
	expect(html).toContain('(2/5 domains)')
	expect(html).toContain('Verified')
	expect(html).toContain('Pending')
	expect(html.match(/Verify/g)?.length).toBe(1)
})

it('replaces the add button with the limit notice at five domains', async () => {
	const html = await render(['a', 'b', 'c', 'd', 'e'].map((name) => ({ domain: `${name}.com`, state: 'verified' })))
	expect(html).toContain('Maximum domain limit reached (5 domains).')
	expect(html).not.toContain('>Add Domain<')
})
