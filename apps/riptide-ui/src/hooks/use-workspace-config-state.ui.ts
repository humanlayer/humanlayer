import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Stream } from 'effect'

import { queryStream, readQueryClient } from '@/effect-ui/query.ui'
import { buildDirectoryPreferenceKey, type RepoExclusions } from '@/lib/task-workspace-preferences'
import type { WorkspaceConfigLoadState } from '@/lib/workspace-config'

import { useNewTaskFormStore } from './stores/newTaskFormStore'
import { useWorkspacePreferencesStore } from './stores/workspacePreferencesStore'
import {
	excludedLocalPathsOf,
	LOADING_STATE,
	loadWorkspaceConfigState,
	repoLocalPathsOf,
	WORKSPACE_CONFIG_QUERY_KEY,
	workspaceConfigQueryKey,
} from './use-workspace-config-state'

// `useWorkspaceConfigLoadState(directory)` as a Stream of its value (Model field: `opaque<WorkspaceConfigLoadState>()`,
// starting at `LOADING_STATE` from the hook file). It is the hook's own query (same key and function), so React and
// the port share one cache entry. Key the Subscription on the directory:
//   Subscription.make('workspaceConfig', [directory], ([directory]) =>
//     workspaceConfigLoadStateStream(directory).pipe(Stream.map(toMessage)))
export const workspaceConfigLoadStateStream = (directory: string): Stream.Stream<WorkspaceConfigLoadState> =>
	queryStream({
		queryKey: workspaceConfigQueryKey(directory),
		queryFn: (): Promise<WorkspaceConfigLoadState> => loadWorkspaceConfigState(directory),
	}).pipe(Stream.map((query) => query.data ?? LOADING_STATE))

// `useInvalidateWorkspaceConfig()`'s function, for a Command body.
export const invalidateWorkspaceConfig: Effect.Effect<void> = Effect.promise(() =>
	readQueryClient().invalidateQueries({ queryKey: [WORKSPACE_CONFIG_QUERY_KEY] }),
)

// `useWorkspaceRepoSelection(loadState, directory)`, split by what it read:
//   - the host id is `effectiveHostStream()`'s (from `./use-effective-host.ui`), as the hook's `useEffectiveHost()`;
//   - `storedRepoExclusionsStream(hostId, directory)` is the persisted exclusions for that host and directory
//     (Model field: `opaque<RepoExclusions | undefined>()`). Key the Subscription on both;
//   - `repoSelectionOf` is the hook's derived value, computed in `view` or `update` from the Model's load state and
//     stored exclusions.
export const storedRepoExclusionsStream = (
	hostId: string | null,
	directory: string,
): Stream.Stream<RepoExclusions | undefined> => {
	const prefsKey = hostId && directory ? buildDirectoryPreferenceKey(hostId, directory) : null
	return zustandStream(useWorkspacePreferencesStore, (state) =>
		prefsKey ? state.directoryAxisPreferencesByKey[prefsKey]?.repoExclusions : undefined,
	)
}

export interface RepoSelection {
	readonly repoLocalPaths: string[]
	readonly excludedLocalPaths: Set<string>
}

export const repoSelectionOf = (
	loadState: WorkspaceConfigLoadState,
	storedExclusions: RepoExclusions | undefined,
): RepoSelection => {
	const repoLocalPaths = repoLocalPathsOf(loadState)
	return { repoLocalPaths, excludedLocalPaths: excludedLocalPathsOf(loadState, storedExclusions, repoLocalPaths) }
}

interface RepoSelectionTarget {
	readonly loadState: WorkspaceConfigLoadState
	readonly hostId: string | null
	readonly directory: string
	readonly selection: RepoSelection
}

const persistExclusions = (target: RepoSelectionTarget, next: Set<string>) => {
	const { loadState, hostId, directory, selection } = target
	if (loadState.status !== 'ready' || !hostId || !directory) {
		return
	}
	useWorkspacePreferencesStore.getState().setDirectoryAxisPreferences(hostId, directory, {
		repoExclusions: { repoLocalPaths: selection.repoLocalPaths, excludedLocalPaths: Array.from(next) },
	})
}

// `toggleRepo(localPath)`, for a Command body. `selection` is `repoSelectionOf(...)` at the time of the click.
export const toggleRepo = (target: RepoSelectionTarget, localPath: string): Effect.Effect<void> =>
	Effect.sync(() => {
		const next = new Set(target.selection.excludedLocalPaths)
		if (next.has(localPath)) {
			next.delete(localPath)
		} else {
			next.add(localPath)
		}
		persistExclusions(target, next)
	})

// `setAllSelected(selected)`, for a Command body.
export const setAllReposSelected = (target: RepoSelectionTarget, selected: boolean): Effect.Effect<void> =>
	Effect.sync(() => {
		persistExclusions(target, selected ? new Set<string>() : new Set(target.selection.repoLocalPaths))
	})

// `usePrimaryRepoOverride(directory)`: the override scoped to the directory (null when it was set for another), as a
// Stream. Key the Subscription on the directory.
export const primaryLocalPathStream = (directory: string): Stream.Stream<string | null> =>
	zustandStream(useNewTaskFormStore, (state) => state.primaryRepoOverride).pipe(
		Stream.map((override) => (override && override.directory === directory ? override.localPath : null)),
		Stream.changes,
	)

// `setPrimaryLocalPath(localPath)`, for a Command body.
export const setPrimaryLocalPath = (directory: string, localPath: string): Effect.Effect<void> =>
	Effect.sync(() => {
		useNewTaskFormStore.getState().setPrimaryRepoOverride(directory, localPath)
	})
