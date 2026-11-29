import type { Html } from '@effect/ui/html'

/** Under the sections: the repositories of the same scope that have no pull requests to show. */
export const GitHubRepositoriesWithoutAppNote = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly repositories: readonly string[]
		/** Settings is admin-only, so it is offered to nobody else. */
		readonly isAdmin: boolean
		readonly onOpenSettings: NoInfer<Msg>
	},
) =>
	h.div
		.class('flex flex-wrap items-center gap-1 px-1 pb-2 text-[10px] text-muted-foreground')
		.attr('data-testid', 'github-repositories-without-app')
		.children(
			h.span
				.class('min-w-0 truncate')
				.children(`HumanLayer was not granted access to ${input.repositories.join(', ')}`),
			input.isAdmin ? h.span.attr('aria-hidden', 'true').children('·') : null,
			input.isAdmin
				? h.button
						.attr('type', 'button')
						.on('click', input.onOpenSettings)
						.class('text-accent transition-colors hover:text-accent/80')
						.children('Open settings')
				: null,
		)
