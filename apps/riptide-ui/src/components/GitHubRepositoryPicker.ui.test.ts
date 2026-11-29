import { HtmlLocator, HtmlPlay } from '@effect/ui/html/testing'
import { Locator, TestHost } from '@effect/ui/testing'
import { it } from '@effect/vitest'
import { Effect } from 'effect'

import { GitHubRepositoryPickerDemo } from './github/__ports__/github-inputs.pair.ui'

const repositories = [
	{
		connectionId: 'c1',
		repositoryId: '1',
		fullName: 'acme/web',
		accountLogin: 'acme',
		private: true,
		archived: false,
	},
	{
		connectionId: 'c1',
		repositoryId: '2',
		fullName: 'acme/docs',
		accountLogin: 'acme',
		private: false,
		archived: false,
	},
	{
		connectionId: 'c2',
		repositoryId: '3',
		fullName: 'octo/old',
		accountLogin: 'octo',
		private: false,
		archived: true,
	},
]

const trigger = HtmlLocator.role('combobox', { name: 'Select an installed repository' })

it.layer(TestHost.layer())('github repository picker (port)', (it) => {
	it.effect('opens, lists the repositories and picks one', () =>
		Effect.gen(function* () {
			const play = yield* HtmlPlay.make(GitHubRepositoryPickerDemo, { repositories, selectedRepositoryId: null })
			yield* play.expect(trigger).toHaveText('Select an installed repository')
			yield* play.click(trigger)
			yield* play.expect(Locator.text('acme/docs')).toExist()
			yield* play.click(Locator.text('acme/docs'))
			yield* play.expect(trigger).toHaveText('acme/docs')
		}),
	)

	it.effect('is disabled without repositories', () =>
		Effect.gen(function* () {
			const play = yield* HtmlPlay.make(GitHubRepositoryPickerDemo, {
				repositories: [],
				selectedRepositoryId: null,
			})
			yield* play.expect(trigger).toBeDisabled()
		}),
	)
})
