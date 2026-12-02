import type { GitHubPushCardState } from '@humanlayer/ui/components/conversation-stream'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'

import { apiQueryStream } from '@/effect-ui/query.ui'
import { useGitHubPushCardStore } from '@/hooks/stores/githubPushCardStore'
import { gitHubStatusStream } from '@/hooks/useGitHubStatus.ui'

export interface GitHubPushCardInput {
	sessionId: string
	/** The push tool call the card sits under; Later and the GitHub tab are remembered per push. */
	toolCallId: string
}

type GitHubStatus = Stream.Success<ReturnType<typeof gitHubStatusStream>>

const branchesStream = (sessionId: string, enabled: boolean) =>
	apiQueryStream(({ queryClient }) => ({
		...queryClient.integrations.github.pullRequests.listPullRequestBranches.queryOptions({
			input: { sessionId },
			context: { silent: true },
		}),
		enabled,
		retry: false,
		staleTime: 30_000,
		refetchOnWindowFocus: true,
	}))

const stateOf = (
	github: GitHubStatus,
	dismissed: boolean,
	noticeOver: boolean,
	branch:
		| { branch: string; repoFullName: string; pullRequest?: { number: number; isDraft: boolean } | null }
		| undefined,
): GitHubPushCardState | null => {
	if (!branch || github === null) {
		return null
	}
	if (github.status === 'not_connected') {
		// The ask goes to whoever can act on it; a member gets the GitHub tab's explanation instead.
		if (dismissed || !github.isAdmin) {
			return null
		}
		return { kind: 'not_connected', branch: branch.branch, repoFullName: branch.repoFullName }
	}
	if (github.status === 'connected' && branch.pullRequest && !noticeOver) {
		return {
			kind: 'pull_request',
			branch: branch.branch,
			number: branch.pullRequest.number,
			isDraft: branch.pullRequest.isDraft,
			checkCount: null,
		}
	}
	return null
}

// `useGitHubPushCardState({ sessionId, toolCallId })` as a Stream of the card's state, null when it says nothing
// (schema: `opaque<GitHubPushCardState | null>()`). Key the Subscription on both ids:
//   Subscription.make('push-card', [sessionId, toolCallId], ([sessionId, toolCallId]) =>
//     gitHubPushCardStateStream({ sessionId, toolCallId }).pipe(Stream.map(ChangedPushCard)))
export const gitHubPushCardStateStream = ({
	sessionId,
	toolCallId,
}: GitHubPushCardInput): Stream.Stream<GitHubPushCardState | null> => {
	const github = gitHubStatusStream()
	const branches = github.pipe(
		Stream.map((status) => status !== null),
		Stream.changes,
		Stream.switchMap((enabled) => branchesStream(sessionId, enabled)),
	)
	return Stream.zipLatestAll(
		github,
		zustandStream(useGitHubPushCardStore, (state) => state.dismissed[sessionId] === true),
		zustandStream(
			useGitHubPushCardStore,
			(state) => state.taken[toolCallId] === true || state.seen[toolCallId] === true,
		),
		branches,
	).pipe(
		Stream.map(([status, dismissed, noticeOver, query]) =>
			stateOf(
				status,
				dismissed,
				noticeOver,
				query.data?.branches.find((candidate) => candidate.isCurrent),
			),
		),
		Stream.changesWith((left, right) => JSON.stringify(left) === JSON.stringify(right)),
	)
}
