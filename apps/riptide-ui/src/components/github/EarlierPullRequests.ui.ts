import type { Html } from '@effect/ui/html'
import type { PullRequestRowType } from '@humanlayer/streams/pr-status'

import { PullRequestLifecyclePill } from './PullRequestLifecyclePill.ui'

export type EarlierPullRequest = Pick<PullRequestRowType, 'number' | 'title' | 'url' | 'state' | 'isDraft'>

/** The pull requests a reused branch had before the one above: one line each, linking to GitHub. Absent when there are none: the caller gets null. */
export const EarlierPullRequests = <Msg>(
	h: Html.H<Msg>,
	input: { readonly pullRequests: readonly EarlierPullRequest[] },
) =>
	input.pullRequests.length === 0
		? null
		: h.section
				.attrs({ 'aria-label': 'Earlier pull requests', 'data-testid': 'earlier-pull-requests' })
				.class('flex flex-col gap-1 px-1 pb-2')
				.children(
					h.div
						.class(
							'flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground after:flex-1 after:border-t after:border-border',
						)
						.children('Earlier pull requests · ', String(input.pullRequests.length)),
					h.ul.class('flex flex-col gap-1').children(
						input.pullRequests.map((pullRequest) =>
							h.li
								.key(String(pullRequest.number))
								.class('flex min-w-0 items-center gap-1.5')
								.children(
									h.a
										.attrs({
											href: pullRequest.url,
											target: '_blank',
											rel: 'noreferrer',
											title: pullRequest.title,
										})
										.class('group flex min-w-0 flex-1 items-baseline gap-1.5 hover:text-accent')
										.children(
											h.span
												.class(
													'shrink-0 font-mono text-xs text-muted-foreground group-hover:text-accent',
												)
												.children('#', String(pullRequest.number)),
											h.span.class('min-w-0 flex-1 truncate text-xs').children(pullRequest.title),
										),
									PullRequestLifecyclePill(h, { pullRequest }),
								),
						),
					),
				)
