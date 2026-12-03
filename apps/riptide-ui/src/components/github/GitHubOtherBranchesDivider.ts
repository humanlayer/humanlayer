import type { Html } from '@effect/ui/html'

/** The rule between the branches the session is on and the rest of the task's. */
export const GitHubOtherBranchesDivider = <Msg>(h: Html.H<Msg>, input: { readonly count: number }) =>
	h.div
		.class(
			'flex items-center gap-2 px-1 text-[10px] uppercase tracking-wider text-muted-foreground after:flex-1 after:border-t after:border-border',
		)
		.attr('data-testid', 'github-other-branches')
		.children(`Other branches in this task · ${input.count}`)
