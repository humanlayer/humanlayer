import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { PullRequestRowType } from '@humanlayer/streams/pr-status'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { format } from 'date-fns'
import { ArrowRight, Check, Clock, ExternalLink, GitBranch, TriangleAlert, X } from 'lucide'

import { PullRequestLifecyclePill } from './PullRequestLifecyclePill.ui'
import { REVIEW_DECISION_LABELS, type ReviewDecision } from './review-decision'
import { type PillStyleUi, StatusPill } from './StatusPill.ui'

// `--terminal-success` and `-warning` have no `@theme` alias, so these two stay arbitrary values.
const SUCCESS_PILL = 'text-[var(--terminal-success)] border-[var(--terminal-success)]/50'
const WARNING_PILL = 'text-[var(--terminal-warning)] border-[var(--terminal-warning)]/50'
const ERROR_PILL = 'text-destructive border-destructive/50'

const REVIEW_DECISIONS: Record<ReviewDecision, PillStyleUi> = {
	APPROVED: { icon: ['Check', Check], label: REVIEW_DECISION_LABELS.APPROVED, className: SUCCESS_PILL },
	CHANGES_REQUESTED: { icon: ['X', X], label: REVIEW_DECISION_LABELS.CHANGES_REQUESTED, className: ERROR_PILL },
	REVIEW_REQUIRED: { icon: ['Clock', Clock], label: REVIEW_DECISION_LABELS.REVIEW_REQUIRED, className: WARNING_PILL },
}

const CONFLICTS: PillStyleUi = { icon: ['TriangleAlert', TriangleAlert], label: 'Conflicts', className: ERROR_PILL }

const StaleNotice = <Msg>(h: Html.H<Msg>, staleSince: number | null | undefined) =>
	typeof staleSince !== 'number'
		? null
		: h.div
				.attrs({ role: 'status', 'data-testid': 'pr-status-stale-notice' })
				.class('font-mono text-xs text-muted-foreground')
				.children('last updated ', format(staleSince, 'HH:mm'))

const BranchIcon = <Msg>(h: Html.H<Msg>) =>
	Icon(h, 'GitBranch', GitBranch, { class: 'h-3 w-3 shrink-0 text-muted-foreground' })

const OpenOnGitHubLink = <Msg>(h: Html.H<Msg>, url: string) =>
	h.a
		.attrs({ href: url, target: '_blank', rel: 'noreferrer' })
		.class(
			'inline-flex w-fit items-center gap-1 rounded-none border border-accent/50 px-1.5 py-0.5 font-mono text-xs uppercase tracking-wide text-accent hover:bg-accent hover:text-accent-foreground',
		)
		.children(Icon(h, 'ExternalLink', ExternalLink, { class: 'h-3 w-3 shrink-0' }), 'Open on GitHub')

/**
 * Identity, lifecycle and location for one pull request. `mergeable === null` (GitHub still
 * computing) renders as absent, not a conflict; `reviewDecision` and conflicts show only while
 * the pull request is open.
 *
 * `branch` comes from `ensureStream` and names the branch before a pull request exists. `lifecycleControl` is a
 * children array drawn between the title and the badges (a `Draft | Ready` control). `staleSince` is when the stream
 * stopped answering, or `null` while it is healthy. Give each block drawn in one view its own `key`: its title
 * tooltip is a headless child.
 */
export const PullRequestStatusBlock = <Msg, C extends View.Children<Msg> = readonly []>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly pullRequest: PullRequestRowType | null
		readonly branch: string | null
		readonly lifecycleControl?: C | undefined
		readonly staleSince?: number | null | undefined
	},
) => {
	const { pullRequest, branch, lifecycleControl, staleSince } = input
	if (!pullRequest) {
		return h.div
			.attrs({ 'data-testid': 'pull-request-status-block' })
			.class('flex flex-col gap-1.5 px-1 py-2 text-xs')
			.children(
				h.div.class('text-muted-foreground').children('No pull request on this branch'),
				branch
					? h.div
							.class('flex min-w-0 items-center gap-1.5 font-mono text-xs')
							.children(BranchIcon(h), h.span.class('min-w-0 truncate').children(branch))
					: null,
				StaleNotice(h, staleSince),
			)
	}

	const isOpen = pullRequest.state === 'open'
	const reviewDecision =
		isOpen && !pullRequest.isDraft && pullRequest.reviewDecision !== null
			? REVIEW_DECISIONS[pullRequest.reviewDecision]
			: null
	const showConflicts = isOpen && pullRequest.mergeable === false

	return h.div
		.attrs({ 'data-testid': 'pull-request-status-block' })
		.class('flex flex-col gap-1.5 px-1 py-2')
		.children(
			h.a
				.attrs({ href: pullRequest.url, target: '_blank', rel: 'noreferrer' })
				.class('group flex min-w-0 items-baseline gap-1.5 hover:text-accent')
				.children(
					h.span
						.class('shrink-0 font-mono text-xs text-muted-foreground group-hover:text-accent')
						.children('#', String(pullRequest.number)),
					Tooltip(h, {
						key: `${input.key ?? 'pull-request'}:title`,
						props: { side: 'bottom' },
						view: (tooltip) =>
							TooltipSpanTrigger(tooltip, h.span.class('min-w-0 flex-1 truncate text-xs')).children(
								pullRequest.title,
								TooltipContent(h, tooltip, {
									class: 'max-w-md break-words text-xs',
									children: [pullRequest.title],
								}),
							),
					}),
				),

			lifecycleControl,

			h.div
				.class('flex flex-wrap items-center gap-1')
				.children(
					PullRequestLifecyclePill(h, { pullRequest }),
					reviewDecision ? StatusPill(h, reviewDecision) : null,
					showConflicts ? StatusPill(h, CONFLICTS) : null,
				),

			h.div
				.class('flex min-w-0 items-center gap-1.5 font-mono text-xs text-muted-foreground')
				.children(
					BranchIcon(h),
					h.span.class('min-w-0 max-w-[45%] truncate text-foreground').children(pullRequest.headRef),
					Icon(h, 'ArrowRight', ArrowRight, { class: 'h-3 w-3 shrink-0' }),
					h.span.class('min-w-0 max-w-[45%] truncate text-foreground').children(pullRequest.baseRef),
				),
			OpenOnGitHubLink(h, pullRequest.url),
			StaleNotice(h, staleSince),
		)
}
