import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { QueriesObserver, type QueryObserverResult } from '@tanstack/query-core'
import { Effect, Stream } from 'effect'

import { createWorkspaceSetupActions } from '@/actions/workspace-setup'
import { ApiBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream, readApi, readQueryClient } from '@/effect-ui/query.ui'

export type WorkspaceStatus = RiptideApiOutputs['projectWorkspaces']['getStatus']
export type SetupRepository = WorkspaceStatus['materializations'][number]['repositories'][number]

/**
 * The first repository whose setup failed, the first still being set up, and
 * whether setup has settled: every repository done, or one failed.
 */
export function readSetup(status: WorkspaceStatus | undefined): {
	failed: SetupRepository | undefined
	working: SetupRepository | undefined
	settled: boolean
} {
	const repositories = status?.materializations.flatMap((entry) => entry.repositories) ?? []
	const failed = repositories.find((repository) => repository.status.error)
	const working = repositories.find((repository) => repository.status.status !== 'done')
	return { failed, working, settled: repositories.length > 0 && (Boolean(failed) || !working) }
}

type Api = ReturnType<typeof readApi>

// `useTaskSetupActions()`: the task setup mutations, which clear errors optimistically and wait for the synced
// transaction. Read them inside a Command body: `taskSetupActions().retry({ rowId, taskId, ... })`.
export const taskSetupActions = () => {
	const sync = readBridge(SyncBridge)
	const syncInternal = readBridge(SyncInternalBridge)
	if (sync === null || syncInternal === null) {
		throw new Error('useSync must be used within a SyncProvider')
	}
	return createWorkspaceSetupActions(
		sync.taskWorkspaceSetupForHostCollection,
		readApi().client.workspaceSetup,
		syncInternal.confirmTx.workspaceSetup,
	)
}

// The hook's `useSetupOptions`: polls while the host works, and stops once setup settles or the task turns out to have no
// workspace.
const setupOptions = (api: Api, taskId: string) => ({
	...api.queryClient.projectWorkspaces.getStatus.queryOptions({ input: { taskId }, context: { silent: true } }),
	retry: false as const,
	refetchInterval: (query: { state: { error: unknown; data: WorkspaceStatus | undefined } }) =>
		query.state.error || readSetup(query.state.data).settled ? (false as const) : 1_000,
})

export type WorkspaceSetupResult = QueryObserverResult<WorkspaceStatus>

// `useWorkspaceSetup(taskId)`'s query as a Stream of its result (schema: `opaque<WorkspaceSetupResult>()`). Key the
// Subscription on `taskId`:
//   Subscription.make('workspace-setup', [taskId], ([taskId]) =>
//     workspaceSetupStream(taskId).pipe(Stream.map((result) => Message.ChangedSetup({ result }))))
// The Model starts from a result with no data (`status: 'pending'`), then `workspaceSetupOf(result)` is the hook's value.
export const workspaceSetupStream = (taskId: string): Stream.Stream<WorkspaceSetupResult> =>
	apiQueryStream((api) => setupOptions(api, taskId))

// The hook's result besides `check` and `queryKey`. `unknown` means the status couldn't be read, so polling stopped.
export const workspaceSetupOf = (result: Pick<WorkspaceSetupResult, 'data' | 'isError' | 'isFetching'>) => ({
	...readSetup(result.data),
	unknown: result.isError && !result.data,
	checking: result.isFetching,
})

// The hook's `check()`: reads the status again. A Command body.
export const checkWorkspaceSetup = (taskId: string) =>
	Effect.suspend(() => {
		const { queryKey } = readApi().queryClient.projectWorkspaces.getStatus.queryOptions({
			input: { taskId },
			context: { silent: true },
		})
		return Effect.promise(() => readQueryClient().refetchQueries({ queryKey, exact: true }))
	}).pipe(Effect.asVoid)

// The hook's `queryKey`, for a consumer that invalidates or clears the status.
export const workspaceSetupQueryKey = (taskId: string) =>
	readApi().queryClient.projectWorkspaces.getStatus.queryOptions({ input: { taskId }, context: { silent: true } })
		.queryKey

// `useFailedSetups(taskIds)`: the tasks whose workspaces failed to set up, as a Stream of sets. Key the Subscription on
// `failedSetupsKey(taskIds)`; the set changes identity only when the failed tasks do, so the task tree only recomputes then.
//   Subscription.make('failed-setups', [failedSetupsKey(taskIds)], ([key]) =>
//     failedSetupsStream(key).pipe(Stream.map((failed) => Message.ChangedFailedSetups({ failed }))))
// The Model starts at an empty set.
export const failedSetupsKey = (taskIds: readonly string[]): string => taskIds.join(',')

export const failedSetupsStream = (taskIdsKey: string): Stream.Stream<ReadonlySet<string>> =>
	bridgeStream(ApiBridge).pipe(
		Stream.switchMap((api) =>
			Stream.suspend(() => {
				const taskIds = taskIdsKey === '' ? [] : taskIdsKey.split(',')
				const observer = new QueriesObserver(
					readQueryClient(),
					taskIds.map((taskId) => setupOptions(api, taskId)),
				)
				return storeStream({
					subscribe: (changed) => observer.subscribe(() => changed()),
					// SAFETY: each observer was built from `getStatus.queryOptions`, so its data is `WorkspaceStatus`.
					read: () => observer.getCurrentResult() as ReadonlyArray<WorkspaceSetupResult>,
				}).pipe(
					// A string key keeps the set stable between polls.
					Stream.map((results) =>
						taskIds.filter((_, index) => readSetup(results[index]?.data).failed).join(','),
					),
					Stream.changes,
					Stream.map((key) => new Set(key ? key.split(',') : [])),
				)
			}),
		),
	)
