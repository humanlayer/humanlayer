import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema } from 'effect'
import { ChevronDown, ExternalLink, GitPullRequestClosed, MessageSquare, UserRound } from 'lucide'

import { MarkdownRenderer } from '@/components/MarkdownRenderer.ui'

export type GitHubIssuePreviewData = RiptideApiOutputs['integrations']['github']['getIssuePreview']

const GitHubIssuePreviewMessage = UiSchema.TaggedEnum({ ToggledDetails: {} })

/**
 * A GitHub issue's card: state, repository, title and comment count, with the description, labels and comments behind
 * a toggle. Draw it as `GitHubIssuePreview(h, { props: { preview } })`.
 */
export const GitHubIssuePreview = Html.component({
	name: 'GitHubIssuePreview',
	props: Schema.Struct({ preview: opaque<GitHubIssuePreviewData>() }),
	model: Schema.Struct({ expanded: Schema.Boolean }),
	message: GitHubIssuePreviewMessage,
	restore: false,
}).make({
	init: () => ({ expanded: false }),
	update: {
		ToggledDetails: ($) => $.evolve({ expanded: (expanded) => !expanded }),
	},
	view: (h, model) => {
		const { preview } = h.props
		const { expanded } = model
		return h.article.class('overflow-hidden rounded-xl border bg-card shadow-sm').children(
			h.div.class('border-b px-4 py-3').children(
				h.div.class('mb-2 flex items-center justify-between gap-3 text-xs text-muted-foreground').children(
					h.div.class('flex min-w-0 items-center gap-2').children(
						Badge(h, {
							variant: preview.state === 'open' ? 'default' : 'secondary',
							class: 'shrink-0 capitalize',
						}).children(preview.state),
						h.span
							.class('truncate font-mono')
							.children(`${preview.repository.fullName}#${preview.issueNumber}`),
					),
					h.span
						.class('flex shrink-0 items-center gap-1')
						.children(
							Icon(h, 'MessageSquare', MessageSquare, { class: 'size-3' }),
							`${preview.comments.length} comments`,
						),
				),
				h.div.class('flex items-center gap-2').children(
					h.a
						.attrs({ href: preview.url, target: '_blank', rel: 'noreferrer', title: preview.title })
						.class('group flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold hover:underline')
						.children(
							h.span.class('truncate').children(preview.title),
							Icon(h, 'ExternalLink', ExternalLink, {
								class: 'size-3.5 shrink-0 opacity-50 group-hover:opacity-100',
							}),
						),
					Button(h, { type: 'button', variant: 'ghost', size: 'icon', class: 'size-7 shrink-0' })
						.attrs({
							'aria-expanded': String(expanded),
							'aria-label': expanded ? 'Hide issue details' : 'Show issue details',
						})
						.on('click', GitHubIssuePreviewMessage.ToggledDetails())
						.children(
							Icon(h, 'ChevronDown', ChevronDown, {
								class: cn('size-4 transition-transform', expanded && 'rotate-180'),
							}),
						),
				),
			),
			expanded &&
				h.div.class('space-y-3 px-4 py-3').children(
					h.div
						.class('flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground')
						.children(
							preview.authorLogin &&
								h.span
									.class('flex items-center gap-1')
									.children(
										Icon(h, 'UserRound', UserRound, { class: 'size-3' }),
										preview.authorLogin,
									),
							preview.assignees.length > 0 &&
								h.span
									.class('flex items-center gap-1')
									.children(
										Icon(h, 'GitPullRequestClosed', GitPullRequestClosed, { class: 'size-3' }),
										preview.assignees.join(', '),
									),
						),
					preview.labels.length > 0 &&
						h.div
							.class('flex flex-wrap gap-1')
							.children(
								preview.labels.map((label) =>
									Badge(h, { variant: 'outline' }).key(label).children(label),
								),
							),
					preview.body
						? h.div.class('max-h-64 overflow-y-auto text-sm').children(
								MarkdownRenderer(h, {
									key: 'body',
									props: { content: preview.body, sessionTaskId: null },
								}),
							)
						: h.p.class('text-xs text-muted-foreground').children('No issue description.'),
				),
			expanded &&
				preview.comments.length > 0 &&
				h.div.class('border-t').children(
					h.div
						.class('border-b px-4 py-2 text-xs font-medium text-muted-foreground')
						.children(`Comments (${preview.comments.length})`),
					h.div.class('max-h-80 divide-y overflow-y-auto').children(
						preview.comments.map((comment) =>
							h.div
								.key(comment.id)
								.class('space-y-2 px-4 py-3')
								.children(
									h.div
										.class('flex items-center justify-between gap-3 text-xs text-muted-foreground')
										.children(
											h.span.children(comment.authorLogin ?? 'Unknown author'),
											h.a
												.attrs({ href: comment.url, target: '_blank', rel: 'noreferrer' })
												.class('inline-flex items-center gap-1 hover:text-foreground')
												.children(
													'View comment',
													Icon(h, 'ExternalLink', ExternalLink, { class: 'size-3' }),
												),
										),
									comment.body
										? h.div.class('text-sm').children(
												MarkdownRenderer(h, {
													key: `comment-${comment.id}`,
													props: { content: comment.body, sessionTaskId: null },
												}),
											)
										: h.p.class('text-xs text-muted-foreground').children('No comment body.'),
								),
						),
					),
				),
		)
	},
})
