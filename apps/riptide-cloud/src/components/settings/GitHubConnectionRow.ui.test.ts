import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { GitHubConnectionRow } from './GitHubConnectionRow.ui'

const connection = (overrides: Record<string, unknown>) =>
	// SAFETY: the row reads only these fields of a connection.
	({
		id: 'c1',
		accountLogin: 'acme',
		accountType: 'Organization',
		status: 'active',
		needsReauth: false,
		repositoryCount: 1,
		repositorySelection: 'all',
		lastReconciledAt: 0,
		managementUrl: 'https://github.com/settings/installations/1',
		suspendedAt: null,
		suspendedByLogin: null,
		permissions: {
			contents: 'write',
			issues: 'write',
			pull_requests: 'write',
			metadata: 'read',
			checks: 'read',
			statuses: 'read',
		},
		...overrides,
	}) as never

const render = (props: Parameters<typeof GitHubConnectionRow>[1]['props']) =>
	Effect.runPromise(HtmlServer.renderToHtml(GitHubConnectionRow, props).pipe(Effect.map(({ html }) => html)))

it('draws a healthy connection with its repository count', async () => {
	const html = await render({ connection: connection({}) })
	expect(html).toContain('data-connection-id="c1"')
	expect(html).toContain('GitHub organization')
	expect(html).toContain('repository')
	expect(html).not.toContain('Installation suspended')
})

it('draws the suspended and reauth states', async () => {
	expect(await render({ connection: connection({ status: 'suspended', suspendedByLogin: 'bob' }) })).toContain(
		'Suspended by bob',
	)
	expect(await render({ connection: connection({ needsReauth: true }) })).toContain('Reconnection required')
})

it('names the missing permissions', async () => {
	const html = await render({
		connection: connection({
			permissions: {
				contents: 'read',
				issues: 'write',
				pull_requests: 'write',
				metadata: 'read',
				checks: 'read',
				statuses: 'read',
			},
		}),
	})
	expect(html).toContain('Repository contents')
})
