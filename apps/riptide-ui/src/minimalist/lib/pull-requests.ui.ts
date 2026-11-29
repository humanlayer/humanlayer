import { Effect, Stream } from 'effect'

import { apiQueryStream, readApi, readQueryClient } from '@/effect-ui/query.ui'

import { pullRequestBranchesQuery } from './pull-requests'

// `useTaskPullRequest(taskId)` as a Stream of the same `{ branch, isLoading, failed, retrying }` (no `retry`: run
// `retryTaskPullRequest(taskId)` in a Command). `pullRequestBadge` and `pullRequestBranchesQuery` stay in `pull-requests.ts`.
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
