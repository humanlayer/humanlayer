import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Stream } from 'effect'

import { queryStream, readQueryClient } from '@/effect-ui/query.ui'
import { readWorkspaceConfig } from '@/integrations/desktop/workspace-config'
import { buildDirectoryPreferenceKey, type RepoExclusions } from '@/lib/task-workspace-preferences'
import { isElectron, isTauri } from '@/lib/utils'
import { readWorkspaceConfigLoadState, type WorkspaceConfigLoadState } from '@/lib/workspace-config'

import { useNewTaskFormStore } from './stores/newTaskFormStore'
import { useWorkspacePreferencesStore } from './stores/workspacePreferencesStore'

export const WORKSPACE_CONFIG_QUERY_KEY = 'workspace-config-load-state'

/** Stable reference for the pending state, so consumers don't see a new object each render. */
export const LOADING_STATE: WorkspaceConfigLoadState = { status: 'loading' }

/** Stable query key for a directory's workspace config load state. */
export function workspaceConfigQueryKey(directory: string) {
	return [WORKSPACE_CONFIG_QUERY_KEY, directory] as const
}

export function sameRepoLocalPaths(left: string[], right: string[]): boolean {
	if (left.length !== right.length) return false
	const leftSet = new Set(left)
	return right.every((path) => leftSet.has(path))
}

/** The load of one directory's workspace config: the query function of `workspaceConfigLoadStateStream`. */
export async function loadWorkspaceConfigState(directory: string): Promise<WorkspaceConfigLoadState> {
	if (!directory || (!isTauri() && !isElectron())) {
		return { status: 'missing' }
	}
	try {
		return await readWorkspaceConfigLoadState(directory, readWorkspaceConfig)
	} catch (err) {
		console.error('[useWorkspaceConfigLoadState] Failed to load workspace config:', err)
		return {
			status: 'error',
			file: 'workspace.json',
			message: err instanceof Error ? err.message : 'Failed to load workspace config',
		}
	}
}

export function repoLocalPathsOf(loadState: WorkspaceConfigLoadState): string[] {
	return loadState.status === 'ready' ? loadState.config.repos.map((repo) => repo.localPath) : []
}

/** The exclusions to apply: the stored ones, only while they were saved for exactly this config's repos. */
export function excludedLocalPathsOf(
	loadState: WorkspaceConfigLoadState,
	storedExclusions: RepoExclusions | undefined,
	repoLocalPaths: string[],
): Set<string> {
	if (
		loadState.status === 'ready' &&
		storedExclusions &&
		sameRepoLocalPaths(storedExclusions.repoLocalPaths, repoLocalPaths)
	) {
		return new Set(storedExclusions.excludedLocalPaths.filter((path) => repoLocalPaths.includes(path)))
	}
	return new Set<string>()
}

// `useWorkspaceConfigLoadState(directory)` as a Stream of its value (Model field: `opaque<WorkspaceConfigLoadState>()`,
// starting at `LOADING_STATE`). It is one query per directory. Key the Subscription on the directory:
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
