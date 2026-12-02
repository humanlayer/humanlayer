import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { GetGitHubStatusOutput } from '@humanlayer/riptide-api-contract/api/integrations/github/get-status'
import type { PullRequestScope } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/ensure-stream'
import type { PullRequestBranch } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/list-branches'
import { TabsContent, type TabsParts } from '@humanlayer/ui/components/tabs.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { keepPreviousData } from '@tanstack/query-core'
import { Schema, Stream } from 'effect'

import { apiQueryStream } from '@/effect-ui/query.ui'
import { gitHubStatusStream } from '@/hooks/useGitHubStatus.ui'

import { GitHubOtherBranchesDivider } from './GitHubOtherBranchesDivider.ui'
import { pullRequestBranchKey, pullRequestScopeKey } from './pull-request-branch'
import type { SessionHostRepositoryReporting } from './useSessionHostRepositoryReporting.ui'
import { sessionHostRepositoryReportingStream } from './useSessionHostRepositoryReporting.ui'
import { WiredDaemonTooOldNotice } from './WiredDaemonTooOldNotice.ui'
import { WiredGitHubConnectPrompt } from './WiredGitHubConnectPrompt.ui'
import { WiredGitHubConnectSkeleton } from './WiredGitHubConnectSkeleton.ui'
import { WiredGitHubRepoSection } from './WiredGitHubRepoSection.ui'
import { WiredGitHubRepositoriesWithoutAppNote } from './WiredGitHubRepositoriesWithoutAppNote.ui'

export const WiredGitHubTabProps = Schema.Struct({
	scope: opaque<PullRequestScope>(),
	/** Changes when a host's workspace setup does, so a remote that appears after mount is picked up. */
	workspaceRevision: Schema.String,
	/** The session a send goes to; a task page passes none, having none. */
	deliverySessionId: Schema.optional(Schema.NullOr(Schema.String)),
})

interface ListedBranches {
	readonly branches: readonly PullRequestBranch[]
}

const WiredGitHubTabMessage = UiSchema.TaggedEnum({
	ChangedGitHubStatus: { github: Schema.NullOr(opaque<GetGitHubStatusOutput>()) },
	ChangedHostReporting: { hostReporting: opaque<SessionHostRepositoryReporting>() },
	ChangedListedBranches: { data: Schema.UndefinedOr(opaque<ListedBranches>()) },
})
type Message = typeof WiredGitHubTabMessage.Type

// Nothing is installed, so every listed branch is uninstalled: the ones pushed to get the ask.
const gitHubConnectContent = <Msg>(h: Html.H<Msg>, branches: readonly PullRequestBranch[], isAdmin: boolean) => {
	const pushedBranches = branches.filter((branch) => branch.isCurrent)
	if (pushedBranches.length === 0) {
		return WiredGitHubConnectPrompt(h, { props: { reason: 'not_connected', isAdmin } })
	}
	return pushedBranches.map((branch) =>
		WiredGitHubConnectSkeleton(h, {
			key: pullRequestBranchKey(branch),
			props: { repoFullName: branch.repoFullName, branch: branch.branch, isAdmin },
		}),
	)
}

const noPullRequestYet = <Msg>(h: Html.H<Msg>) =>
	h.div
		.class('flex flex-col gap-1 px-2 py-3 text-xs')
		.attr('data-testid', 'github-panel-empty')
		.children(
			h.span.class('text-foreground').children('No pull request yet'),
			h.span
				.class('text-muted-foreground')
				.children(
					'A branch this task works on in a connected repository shows up here, with its pull request once one is opened.',
				),
		)

const UNKNOWN_REPORTING: SessionHostRepositoryReporting = { state: 'unknown', hostName: null }

// The body of the GitHub tab: one section per repository and branch the server lists for the scope, the branches the
// session is on now open over the rest of the task's. Draw it through `WiredGitHubTab`.
const WiredGitHubTabBody = Html.component({
	name: 'WiredGitHubTabBody',
	props: WiredGitHubTabProps,
	model: Schema.Struct({
		github: Schema.NullOr(opaque<GetGitHubStatusOutput>()),
		hostReporting: opaque<SessionHostRepositoryReporting>(),
		data: Schema.UndefinedOr(opaque<ListedBranches>()),
	}),
	message: WiredGitHubTabMessage,
	restore: false,
}).make({
	init: () => ({ github: null, hostReporting: UNKNOWN_REPORTING, data: undefined }),
	update: {
		ChangedGitHubStatus: ($, { github }) => $.evolve({ github }),
		ChangedHostReporting: ($, { hostReporting }) => $.evolve({ hostReporting }),
		ChangedListedBranches: ($, { data }) => $.evolve({ data }),
	},
	subscriptions: ({ props }) => {
		const { scope, workspaceRevision } = props
		return [
			Subscription.make(
				'github-status',
				gitHubStatusStream().pipe(
					Stream.map((github): Message => WiredGitHubTabMessage.ChangedGitHubStatus({ github })),
				),
			),
			Subscription.make('host-reporting', [props.deliverySessionId ?? null], ([sessionId]) =>
				sessionHostRepositoryReportingStream(sessionId).pipe(
					Stream.map((hostReporting) => WiredGitHubTabMessage.ChangedHostReporting({ hostReporting })),
				),
			),
			Subscription.make('list-branches', [pullRequestScopeKey(scope), workspaceRevision], ([, revision]) =>
				apiQueryStream(({ queryClient }) => {
					const listBranches =
						queryClient.integrations.github.pullRequests.listPullRequestBranches.queryOptions({
							input: scope,
							context: { silent: true },
						})
					return {
						...listBranches,
						queryKey: [...listBranches.queryKey, revision],
						placeholderData: keepPreviousData,
						retry: false,
						staleTime: 30_000,
						refetchOnWindowFocus: true,
					}
				}).pipe(
					Stream.map((query) => query.data),
					Stream.changesWith((left, right) => left === right),
					Stream.map((data) => WiredGitHubTabMessage.ChangedListedBranches({ data })),
				),
			),
		]
	},
	view: (h, model) => {
		const { scope, deliverySessionId = null } = h.props
		const { github, hostReporting, data } = model
		const listed = data?.branches ?? []
		const branches = listed.filter((branch) => branch.installed !== false)
		const repositoriesWithoutTheApp = [
			...new Set(listed.filter((branch) => !branch.installed).map((branch) => branch.repoFullName)),
		]
		const currentBranches = branches.filter((branch) => branch.isCurrent)
		const otherBranches = branches.filter((branch) => !branch.isCurrent)
		const renderSection = (branch: PullRequestBranch) =>
			WiredGitHubRepoSection(h, {
				key: pullRequestBranchKey(branch),
				props: {
					scope,
					branch,
					hideRepoHeader: branches.length === 1,
					preferOpen: branch.isCurrent,
					deliverySessionId,
				},
			})
		const content = (() => {
			if (github?.status === 'disabled') {
				return WiredGitHubConnectPrompt(h, { props: { reason: github.status, isAdmin: github.isAdmin } })
			}
			if (github?.status === 'not_connected') {
				return gitHubConnectContent(h, listed, github.isAdmin)
			}
			if (branches.length > 0) {
				return [
					...currentBranches.map(renderSection),
					currentBranches.length > 0 && otherBranches.length > 0
						? GitHubOtherBranchesDivider(h, { count: otherBranches.length })
						: null,
					...otherBranches.map(renderSection),
					repositoriesWithoutTheApp.length > 0
						? WiredGitHubRepositoriesWithoutAppNote(h, {
								props: { repositories: repositoriesWithoutTheApp, isAdmin: github?.isAdmin ?? false },
							})
						: null,
				]
			}
			if (hostReporting.state === 'cannot_report') {
				return WiredDaemonTooOldNotice(h, { props: { hostName: hostReporting.hostName } })
			}
			if (repositoriesWithoutTheApp.length > 0) {
				return WiredGitHubConnectPrompt(h, {
					props: {
						reason: 'repositories_without_app',
						isAdmin: github?.isAdmin ?? false,
						repositories: repositoriesWithoutTheApp,
					},
				})
			}
			if (data) {
				return noPullRequestYet(h)
			}
			return null
		})()
		return h.div
			.class('flex h-full min-h-0 flex-col gap-2 overflow-y-auto')
			.attr('data-testid', 'github-panel')
			.children(content)
	},
})

/**
 * The GitHub tab body: one section per repository and branch the server lists for the scope, the branches the session is
 * on now open over the rest of the task's. Draw it inside the tabs' root:
 * `WiredGitHubTab(h, tabs, { props: { scope, workspaceRevision, deliverySessionId? } })`. React force-mounted it so the
 * sections keep reporting into the panel store for the tab badge while the tab is shut: the owner's `tabs` entry for it
 * must be `{ value: 'github', keepMounted: true }`, or nothing is drawn (and nothing reports) while another tab is active.
 */
export const WiredGitHubTab = <Msg>(
	h: Html.H<Msg>,
	tabs: TabsParts,
	input: { readonly props: typeof WiredGitHubTabProps.Type },
) =>
	TabsContent(h, tabs, {
		value: 'github',
		class: 'mt-0 min-h-0 flex-1 overflow-hidden data-[state=inactive]:hidden',
	})?.children(WiredGitHubTabBody(h, { props: input.props }))
