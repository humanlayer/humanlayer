import { Effect, Stream } from 'effect'

import type { CheckGroups } from '@/components/github/check-groups'
import { apiQueryStream, readApi, readQueryClient } from '@/effect-ui/query.ui'
import type { RiptideApiQueryClient } from '@/orpc/client'

type RiptideQueryClient = RiptideApiQueryClient

/** The task's branches and their PRs. The panel and the PR inbox share one cache entry per task. */
export function pullRequestBranchesQuery(orpc: RiptideQueryClient, taskId: string) {
	return {
		...orpc.integrations.github.pullRequests.listPullRequestBranches.queryOptions({
			input: { taskId },
			context: { silent: true },
		}),
		retry: false,
		staleTime: 30_000,
	}
}

export type PullRequestBadge = { label: string; tone: 'add' | 'del' | 'muted' }

/**
 * The one thing worth knowing about a PR at a glance, most urgent first:
 * closed or merged, then failing checks, running checks, requested changes, draft, approval, passing checks.
 */
export function pullRequestBadge(
	pr: { state: string; isDraft: boolean; reviewDecision?: string | null },
	checks: Pick<CheckGroups, 'failed' | 'running' | 'passed'>,
): PullRequestBadge {
	if (pr.state === 'merged') return { label: 'Merged', tone: 'muted' }
	if (pr.state === 'closed') return { label: 'Closed', tone: 'muted' }
	if (checks.failed.length > 0) return { label: `${checks.failed.length} failing`, tone: 'del' }
	if (checks.running.length > 0) return { label: `${checks.running.length} running`, tone: 'muted' }
	if (pr.reviewDecision === 'CHANGES_REQUESTED') return { label: 'Changes requested', tone: 'del' }
	if (pr.isDraft) return { label: 'Draft', tone: 'muted' }
	if (pr.reviewDecision === 'APPROVED') return { label: 'Approved', tone: 'add' }
	if (checks.passed.length > 0) return { label: 'Checks pass', tone: 'add' }
	return { label: 'Open', tone: 'muted' }
}

// `useTaskPullRequest(taskId)` as a Stream of the same `{ branch, isLoading, failed, retrying }` (no `retry`: run
// `retryTaskPullRequest(taskId)` in a Command). `pullRequestBadge` and `pullRequestBranchesQuery` are above.
// Declare it keyed on the id, and give the Model field `opaque<TaskPullRequest>()`:
//   Subscription.make('task-pull-request', [taskId], (id) => taskPullRequestStream(id).pipe(Stream.map(ChangedPullRequest)))
export const taskPullRequestStream = (taskId: string) =>
	apiQueryStream((api) => ({
		...pullRequestBranchesQuery(api.queryClient, taskId),
		refetchOnWindowFocus: true,
	})).pipe(
		Stream.map(({ data, isLoading, isError, isFetching }) => {
			const branches = (data?.branches ?? []).filter((branch) => branch.installed)
			const withPr = branches.filter((branch) => branch.pullRequest)
			const branch =
				withPr.find((entry) => entry.isCurrent) ??
				withPr[0] ??
				branches.find((entry) => entry.isCurrent) ??
				null
			return { branch, isLoading, failed: isError && !data, retrying: isFetching }
		}),
	)

export type TaskPullRequest = Stream.Success<ReturnType<typeof taskPullRequestStream>>

// `retry` of the hook: ask GitHub again.
export const retryTaskPullRequest = (taskId: string): Effect.Effect<void> =>
	Effect.suspend(() =>
		Effect.promise(() =>
			readQueryClient().refetchQueries({
				queryKey: pullRequestBranchesQuery(readApi().queryClient, taskId).queryKey,
				exact: true,
			}),
		),
	).pipe(Effect.asVoid)
