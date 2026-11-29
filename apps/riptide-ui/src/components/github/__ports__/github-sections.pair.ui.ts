import { Html } from '@effect/ui/html'
import type { PullRequestRowType } from '@humanlayer/streams/pr-status'
import { Schema } from 'effect'

import type { EarlierPullRequest } from '../EarlierPullRequests'
import { EarlierPullRequests } from '../EarlierPullRequests.ui'
import { GitHubRepoSection } from '../GitHubRepoSection.ui'
import { PullRequestStatusBlock } from '../PullRequestStatusBlock.ui'

export const GitHubSectionsVariant = Schema.Literals([
	'repo-open',
	'repo-shut',
	'repo-current',
	'repo-two',
	'repo-controlled',
	'earlier',
	'status-ready',
	'status-draft',
	'status-conflicting',
	'status-unknown-mergeability',
	'status-merged',
	'status-none',
	'status-none-branchless',
	'status-stale',
])

export const pullRequestOf = (
	changes: {
		readonly state?: PullRequestRowType['state']
		readonly isDraft?: boolean
		readonly mergeable?: boolean | null
		readonly reviewDecision?: PullRequestRowType['reviewDecision']
	} = {},
): PullRequestRowType => ({
	id: 'humanlayer/syncopate:integrate-github-pr-status-and-checks-display',
	number: 2261,
	title: 'Show GitHub pull request status and checks in the session sidebar',
	url: 'https://github.com/humanlayer/syncopate/pull/2261',
	state: changes.state ?? 'open',
	isDraft: changes.isDraft ?? false,
	headRef: 'integrate-github-pr-status-and-checks-display',
	baseRef: 'main',
	headSha: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
	mergeable: changes.mergeable === undefined ? true : changes.mergeable,
	reviewDecision: changes.reviewDecision === undefined ? 'REVIEW_REQUIRED' : changes.reviewDecision,
	unresolvedThreadCount: null,
	resolvedThreadCount: null,
	changesRequestedReviews: null,
	merge: null,
})

export const pullRequest = pullRequestOf()

export const earlierPullRequests: readonly EarlierPullRequest[] = [
	{
		number: 2188,
		title: 'Show GitHub pull request status in the sidebar',
		url: 'https://github.com/humanlayer/syncopate/pull/2188',
		state: 'merged',
		isDraft: false,
	},
	{
		number: 2140,
		title: 'A draft that ran out of road and has a rather long title that has to truncate',
		url: 'https://github.com/humanlayer/syncopate/pull/2140',
		state: 'closed',
		isDraft: true,
	},
	{
		number: 2101,
		title: 'Sidebar checks',
		url: 'https://github.com/humanlayer/syncopate/pull/2101',
		state: 'open',
		isDraft: false,
	},
]

export const STALE_SINCE = new Date(2026, 7, 30, 9, 41).getTime()

export const GitHubSectionsDemo = Html.component({
	name: 'GitHubSectionsDemo',
	props: Schema.Struct({ variant: GitHubSectionsVariant }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const panel = () => h.p.class('px-1 text-xs').children('Pull request panel')
		switch (h.props.variant) {
			case 'repo-open':
				return GitHubRepoSection(h, {
					name: 'humanlayer/syncopate',
					branch: 'feat/metrics-cost',
					failingCheckCount: 1,
					pullRequest,
					children: [panel()],
				})
			case 'repo-shut':
				return GitHubRepoSection(h, {
					name: 'humanlayer/syncopate',
					branch: 'feat/metrics-cost',
					failingCheckCount: 1,
					pullRequest,
					defaultOpen: false,
					children: [panel()],
				})
			case 'repo-current':
				return GitHubRepoSection(h, {
					name: 'humanlayer/syncopate',
					branch: 'feat/metrics-cost',
					isCurrent: true,
					failingCheckCount: 0,
					pullRequest,
					children: [panel()],
				})
			case 'repo-two':
				return h.div.class('flex flex-col gap-2').children(
					GitHubRepoSection(h, {
						key: 'current',
						name: 'humanlayer/syncopate',
						branch: 'feat/metrics-cost',
						isCurrent: true,
						failingCheckCount: 1,
						pullRequest,
						children: [panel()],
					}),
					GitHubRepoSection(h, {
						key: 'other',
						name: 'humanlayer/agentlayer',
						branch: 'feat/metrics-cost',
						failingCheckCount: 0,
						pullRequest: { state: 'open', isDraft: true },
						defaultOpen: false,
						children: [panel()],
					}),
				)
			case 'repo-controlled':
				return GitHubRepoSection(h, {
					name: 'humanlayer/syncopate',
					branch: 'feat/metrics-cost',
					failingCheckCount: 2,
					pullRequest: { state: 'merged', isDraft: false },
					open: false,
					children: [panel()],
				})
			case 'earlier':
				return EarlierPullRequests(h, { pullRequests: earlierPullRequests }) ?? h.text('')
			case 'status-ready':
				return PullRequestStatusBlock(h, { pullRequest, branch: pullRequest.headRef })
			case 'status-draft':
				return PullRequestStatusBlock(h, {
					pullRequest: pullRequestOf({ isDraft: true, reviewDecision: null }),
					branch: pullRequest.headRef,
				})
			case 'status-conflicting':
				return PullRequestStatusBlock(h, {
					pullRequest: pullRequestOf({ mergeable: false }),
					branch: pullRequest.headRef,
				})
			case 'status-unknown-mergeability':
				return PullRequestStatusBlock(h, {
					pullRequest: pullRequestOf({ mergeable: null, reviewDecision: 'APPROVED' }),
					branch: pullRequest.headRef,
				})
			case 'status-merged':
				return PullRequestStatusBlock(h, {
					pullRequest: pullRequestOf({ state: 'merged', reviewDecision: 'APPROVED' }),
					branch: pullRequest.headRef,
				})
			case 'status-none':
				return PullRequestStatusBlock(h, { pullRequest: null, branch: 'feat/metrics-cost' })
			case 'status-none-branchless':
				return PullRequestStatusBlock(h, { pullRequest: null, branch: null })
			case 'status-stale':
				return PullRequestStatusBlock(h, {
					pullRequest,
					branch: pullRequest.headRef,
					staleSince: STALE_SINCE,
				})
		}
	},
})
