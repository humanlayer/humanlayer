import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { CheckRowType, PullRequestRowType } from '@humanlayer/streams/pr-status'
import { Schema } from 'effect'

import { GitHubConnectSkeleton } from '../GitHubConnectSkeleton.ui'
import { SidebarWidgetGitHub } from '../SidebarWidgetGitHub.ui'

export const GitHubWiredVariant = Schema.Literals([
	'connect-admin',
	'connect-admin-no-org',
	'connect-member',
	'sidebar-live',
	'sidebar-no-pr',
	'sidebar-no-checks',
	'sidebar-unavailable',
	'sidebar-recorded',
	'sidebar-loading',
])

export const reviewedPullRequest: PullRequestRowType = {
	id: 'humanlayer/syncopate:integrate-github-pr-status-and-checks-display',
	number: 2261,
	title: 'Show GitHub pull request status and checks in the session sidebar',
	url: 'https://github.com/humanlayer/syncopate/pull/2261',
	state: 'open',
	isDraft: false,
	headRef: 'integrate-github-pr-status-and-checks-display',
	baseRef: 'main',
	headSha: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
	mergeable: true,
	reviewDecision: 'CHANGES_REQUESTED',
	unresolvedThreadCount: 3,
	resolvedThreadCount: 37,
	changesRequestedReviews: [
		{
			login: 'K-Mistele',
			body: 'Move the parsing into the github service and delete the wrapper.',
			submittedAt: '2026-09-01T10:00:00Z',
			url: 'https://github.com/humanlayer/syncopate/pull/2261#pullrequestreview-1',
		},
	],
	merge: null,
}

const check = (overrides: Partial<CheckRowType>): CheckRowType => ({
	id: overrides.name ?? 'check',
	name: 'typecheck',
	headSha: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
	status: 'COMPLETED',
	conclusion: 'SUCCESS',
	detailsUrl: 'https://github.com/humanlayer/syncopate/actions/runs/1/job/2',
	startedAt: '2026-08-30T09:00:00Z',
	completedAt: '2026-08-30T09:01:12Z',
	...overrides,
})

export const checks: CheckRowType[] = [
	check({ name: 'typecheck', conclusion: 'FAILURE' }),
	check({ name: 'test / riptide-api', conclusion: 'FAILURE' }),
	check({ name: 'lint' }),
	check({ name: 'quality' }),
]

const DemoMessage = UiSchema.TaggedEnum({ ClickedConnect: {} })

export const GitHubWiredDemo = Html.component({
	name: 'GitHubWiredDemo',
	props: Schema.Struct({ variant: GitHubWiredVariant }),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const connect = DemoMessage.ClickedConnect()
		switch (h.props.variant) {
			case 'connect-admin':
				return GitHubConnectSkeleton(h, {
					repoFullName: 'humanlayer/syncopate',
					branch: 'fix-flaky-retry',
					isAdmin: true,
					orgName: 'humanlayer',
					onConnect: connect,
				})
			case 'connect-admin-no-org':
				return GitHubConnectSkeleton(h, {
					repoFullName: 'humanlayer/syncopate',
					branch: 'fix-flaky-retry',
					isAdmin: true,
					orgName: null,
					onConnect: connect,
				})
			case 'connect-member':
				return GitHubConnectSkeleton(h, {
					repoFullName: 'humanlayer/syncopate',
					branch: 'fix-flaky-retry',
					isAdmin: false,
					orgName: 'humanlayer',
					onConnect: connect,
				})
			case 'sidebar-live':
				return SidebarWidgetGitHub(h, {
					pullRequest: reviewedPullRequest,
					branch: reviewedPullRequest.headRef,
					checks,
				})
			case 'sidebar-no-pr':
				return SidebarWidgetGitHub(h, { pullRequest: null, branch: 'feat/metrics-cost', checks: [] })
			case 'sidebar-no-checks':
				return SidebarWidgetGitHub(h, {
					pullRequest: reviewedPullRequest,
					branch: reviewedPullRequest.headRef,
					checks: [],
				})
			case 'sidebar-unavailable':
				return SidebarWidgetGitHub(h, {
					pullRequest: null,
					branch: 'feat/metrics-cost',
					checks: [],
					state: 'unavailable',
				})
			case 'sidebar-recorded':
				return SidebarWidgetGitHub(h, {
					pullRequest: reviewedPullRequest,
					branch: reviewedPullRequest.headRef,
					checks: [],
					state: 'recorded',
				})
			case 'sidebar-loading':
				return SidebarWidgetGitHub(h, {
					pullRequest: null,
					branch: 'feat/metrics-cost',
					checks: [],
					hasPullRequest: true,
					state: 'loading',
				})
		}
	},
})
