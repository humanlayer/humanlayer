import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { GitHubRepository } from '@humanlayer/riptide-api-contract/api/integrations/github/schemas'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'
import { Archive, GitBranch, LoaderCircle, Lock, Search } from 'lucide'

export const GitHubRepositoryListProps = Schema.Struct({
	/** Persisted inventory for one connection, from `integrations.github.listRepositories`. */
	repositories: Schema.optional(opaque<ReadonlyArray<GitHubRepository>>()),
	loading: Schema.optional(Schema.Boolean),
	error: Schema.optional(Schema.Boolean),
})

const GitHubRepositoryListMessage = UiSchema.TaggedEnum({
	UpdatedQuery: { value: Schema.String },
})

// `GitHubRepositoryList(h, { props: { repositories, loading, error } })`. Owns only the local search query.
export const GitHubRepositoryList = Html.component({
	name: 'GitHubRepositoryList',
	props: GitHubRepositoryListProps,
	model: Schema.Struct({ query: Schema.String }),
	message: GitHubRepositoryListMessage,
}).make({
	init: () => ({ query: '' }),
	update: {
		UpdatedQuery: ($, { value }) => $.evolve({ query: value }),
	},
	view: (h, model) => {
		const { repositories, loading = false, error = false } = h.props

		if (loading) {
			return h.div
				.class('flex items-center gap-2 rounded-md border border-dashed p-3 text-sm text-muted-foreground')
				.children(
					Icon(h, 'LoaderCircle', LoaderCircle, { class: 'size-4 animate-spin' }),
					' Loading repositories…',
				)
		}

		if (error) {
			return h.p
				.class('rounded-md border border-dashed p-3 text-sm text-destructive')
				.children('Could not load repositories. Refresh this connection to try again.')
		}

		const allRepositories = repositories ?? []

		if (allRepositories.length === 0) {
			return h.p
				.class('rounded-md border border-dashed p-3 text-sm text-muted-foreground')
				.children('No repositories are available for this installation yet.')
		}

		const normalizedQuery = model.query.trim().toLowerCase()
		const matches = normalizedQuery
			? allRepositories.filter((repository) => repository.fullName.toLowerCase().includes(normalizedQuery))
			: allRepositories

		return h.div.class('space-y-2').children(
			h.div.class('relative').children(
				Icon(h, 'Search', Search, {
					class: 'pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground',
				}),
				Input(h, { class: 'pl-8' })
					.attrs({ placeholder: 'Search repositories…', 'aria-label': 'Search repositories' })
					.value(model.query)
					.on('input', ({ value }) => GitHubRepositoryListMessage.UpdatedQuery({ value })),
			),
			matches.length === 0
				? h.p
						.class('px-1 py-3 text-sm text-muted-foreground')
						.children(`No repositories match "${model.query}".`)
				: h.ul.class('max-h-64 space-y-1 overflow-y-auto').children(
						...matches.map((repository) =>
							h.li
								.key(repository.id)
								.attrs({ 'data-repository-id': repository.id })
								.class(
									'flex items-center justify-between gap-3 rounded-md border bg-background px-3 py-2',
								)
								.children(
									h.div
										.class('min-w-0')
										.children(
											h.p.class('truncate text-sm font-medium').children(repository.fullName),
											h.p
												.class('flex items-center gap-1 text-xs text-muted-foreground')
												.children(
													Icon(h, 'GitBranch', GitBranch, { class: 'size-3' }),
													repository.defaultBranch,
												),
										),
									h.div.class('flex shrink-0 items-center gap-1.5').children(
										repository.archived
											? Badge(h, {
													variant: 'outline',
													class: 'gap-1 text-muted-foreground',
												}).children(
													Icon(h, 'Archive', Archive, { class: 'size-3' }),
													' Archived',
												)
											: undefined,
										repository.private
											? Badge(h, { variant: 'secondary', class: 'gap-1' }).children(
													Icon(h, 'Lock', Lock, { class: 'size-3' }),
													' Private',
												)
											: Badge(h, { variant: 'outline', class: 'gap-1' }).children('Public'),
									),
								),
						),
					),
		)
	},
})
