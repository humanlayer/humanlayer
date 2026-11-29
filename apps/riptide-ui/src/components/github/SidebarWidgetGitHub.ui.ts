import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { CheckRowType, PullRequestRowType } from '@humanlayer/streams/pr-status'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { GitBranch } from 'lucide'

import type { GitHubPanelState } from './panel-state'
import { PullRequestChecksBlock } from './PullRequestChecksBlock.ui'
import { PullRequestReviewBlock } from './PullRequestReviewBlock.ui'
import { PullRequestStatusBlock } from './PullRequestStatusBlock.ui'

/** The end of the road for a branch whose status the server could not answer for. */
const PullRequestUnavailable = <Msg>(h: Html.H<Msg>, branch: string | null) =>
	h.div
		.attrs({ role: 'status', 'data-testid': 'pull-request-unavailable' })
		.class('flex flex-col gap-1.5 px-1 py-2 text-xs')
		.children(
			h.div.class('text-muted-foreground').children('Pull request status unavailable'),
			branch
				? h.div
						.class('flex min-w-0 items-center gap-1.5 font-mono text-xs')
						.children(
							Icon(h, 'GitBranch', GitBranch, { class: 'h-3 w-3 shrink-0 text-muted-foreground' }),
							h.span.class('min-w-0 truncate').children(branch),
						)
				: null,
		)

/**
 * Marks a panel drawn from the record alone as out of date. Names no cause: what failed is the
 * status stream, so blaming GitHub would send the reader to the wrong status page.
 */
const RecordedNotice = <Msg>(h: Html.H<Msg>) =>
	h.div
		.attrs({ role: 'status', 'data-testid': 'pull-request-recorded-notice' })
		.class('px-1 font-mono text-xs text-muted-foreground')
		.children("couldn't refresh · showing the last saved state")

/** What the checks block needs to know about the session's prompt delivery; the press is `onSendChecks`. */
export interface SidebarCheckDelivery {
	readonly kind: 'send' | 'queue' | 'copy'
	readonly pending: boolean
	readonly pendingSelection: readonly string[] | null | undefined
	readonly error: string | null
}

const PullRequestHeader = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly pullRequest: PullRequestRowType | null
		readonly branch: string | null
		readonly hasPullRequest?: boolean | undefined
		readonly staleSince?: number | null | undefined
		readonly state: GitHubPanelState
	},
) => {
	const { pullRequest, branch, hasPullRequest, staleSince, state } = input
	if (state === 'unavailable') {
		return PullRequestUnavailable(h, branch)
	}
	if (!pullRequest && (hasPullRequest || state === 'loading')) {
		return h.div
			.class('px-1 py-2 text-xs text-muted-foreground')
			.attr('data-testid', 'pull-request-loading')
			.children('Loading pull request…')
	}
	return PullRequestStatusBlock(h, { key: input.key, pullRequest, branch, staleSince })
}

/**
 * The GitHub tab's pull request panel: status, checks, review, then the merge row the caller passes.
 *
 * Call: `SidebarWidgetGitHub(h, { key, pullRequest, branch, checks, hasPullRequest, state, staleSince, delivery,
 * onSendChecks: (selection) => msg, children: [mergeRow] })`. `delivery` is the data half of React's
 * `CheckDeliveryControls`; its `sendChecks` is `onSendChecks`. Give each panel drawn in one view its own `key`: the
 * status block's title tooltip is a headless child.
 */
export const SidebarWidgetGitHub = <Msg, C extends View.Children<Msg> = readonly []>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly pullRequest: PullRequestRowType | null
		readonly branch: string | null
		readonly checks: readonly CheckRowType[]
		/** `ensureStream` already knows whether the branch has one, before the stream replays it. */
		readonly hasPullRequest?: boolean | undefined
		/** What the section can honestly say about this branch right now. */
		readonly state?: GitHubPanelState | undefined
		readonly staleSince?: number | null | undefined
		/** The session's prompt delivery; absent on a task page, where nothing can be sent. */
		readonly delivery?: SidebarCheckDelivery | null | undefined
		readonly onSendChecks?: ((selection: readonly string[] | null) => Msg) | undefined
		/** The merge row, at the bottom; absent while nothing on the pull request can be pressed. */
		readonly children?: C | undefined
	},
) => {
	const { key, pullRequest, branch, checks, hasPullRequest, staleSince, children } = input
	const state = input.state ?? 'live'
	const delivery = input.delivery ?? null
	const onSendChecks = input.onSendChecks
	return h.div
		.class('flex h-full min-h-0 flex-col gap-2 overflow-y-auto')
		.attr('data-testid', 'sidebar-widget-github')
		.children(
			PullRequestHeader(h, { key, pullRequest, branch, hasPullRequest, staleSince, state }),
			state === 'recorded' ? RecordedNotice(h) : null,
			checks.length === 0
				? null
				: PullRequestChecksBlock(h, {
						key,
						props: {
							checks,
							delivery:
								delivery === null
									? null
									: {
											kind: delivery.kind,
											pending: delivery.pending,
											pendingSelection: delivery.pendingSelection,
											error: delivery.error,
										},
						},
						onEmit: {
							RequestedSendChecks: ({ selection }) => onSendChecks?.(selection),
						},
					}),
			pullRequest ? PullRequestReviewBlock(h, { pullRequest }) : null,
			children ?? null,
		)
}
