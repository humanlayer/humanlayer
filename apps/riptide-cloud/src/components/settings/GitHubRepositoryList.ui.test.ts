import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { GitHubRepositoryList } from './GitHubRepositoryList.ui'

const repository = (id: string, fullName: string, isPrivate: boolean) =>
	// SAFETY: the list reads only these fields of a repository.
	({ id, fullName, defaultBranch: 'main', archived: false, private: isPrivate }) as never

const render = (props: Parameters<typeof GitHubRepositoryList>[1]['props']) =>
	Effect.runPromise(HtmlServer.renderToHtml(GitHubRepositoryList, props).pipe(Effect.map(({ html }) => html)))

it('draws loading, error and empty states in that order of precedence', async () => {
	expect(await render({ loading: true, error: true })).toContain('Loading repositories…')
	expect(await render({ error: true })).toContain('Could not load repositories.')
	expect(await render({ repositories: [] })).toContain('No repositories are available for this installation yet.')
})

it('draws a row per repository with its visibility', async () => {
	const html = await render({
		repositories: [repository('1', 'acme/api', true), repository('2', 'acme/web', false)],
	})
	expect(html).toContain('data-repository-id="1"')
	expect(html).toContain('acme/web')
	expect(html).toContain('Private')
	expect(html).toContain('Public')
	expect(html).toContain('aria-label="Search repositories"')
})
