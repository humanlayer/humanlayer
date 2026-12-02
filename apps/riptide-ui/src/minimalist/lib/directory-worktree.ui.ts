import { Command, Component } from '@effect/ui'
import type { WorkspaceSpec } from '@humanlayer/schemas/effect/workspace'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { queryStream } from '@/effect-ui/query.ui'
import { isColocatedHost, localHostIdStream } from '@/hooks/use-colocated.ui'
import { readWorkspaceConfig } from '@/integrations/desktop/workspace-config'
import { isDesktop } from '@/lib/utils'
import { WORKSPACE_CONFIG_DEFAULTS } from '@/lib/workspace-config'
import {
	type LauncherWorkspaceReadState,
	projectWorkspaceLaunch,
	resolveWorkspaceReadState,
} from '@/modules/launcher-v3/launcher-v3-workspace'

import { branchName, gitPrefsStream } from './git-prefs.ui'

/** The worktrees a directory task starts in, and the directory its first session opens. */
export type DirectoryWorkspace = { workspaceSpec: WorkspaceSpec; defaultWorkingDirectory: string }

/**
 * Whether a directory task can start in fresh worktrees: `plan` builds them for a task slug from
 * the directory's workspace.json, or from an implied single-repository one when there is none.
 * `reason` says why not, when the configuration is there but can't be used.
 */
export type DirectoryWorktree =
	| {
			kind: 'available'
			configured: boolean
			repositories: number
			plan: (slug: string) => DirectoryWorkspace
	  }
	| { kind: 'unavailable'; reason: string | null }

export type Snapshot = { readState: LauncherWorkspaceReadState; isInsideGitRepository: boolean | undefined }

/** The directory's workspace configuration as the desktop app reads it; the query function of the directory worktree stream. */
export async function readDirectorySnapshot(path: string): Promise<Snapshot> {
	const [repo, local] = await Promise.all([readWorkspaceConfig(path, 'repo'), readWorkspaceConfig(path, 'local')])
	return {
		readState: resolveWorkspaceReadState({
			directory: path,
			repoContent: repo.content,
			localContent: local.content,
			selectedRepository: repo.selectedRepository,
		}),
		isInsideGitRepository: repo.isInsideGitRepository,
	}
}

/**
 * What a directory offers once its configuration is read. Branches follow workspace.json's
 * branchTemplate; without one they get the Settings → Git prefix, as project branches do.
 * Exported for tests.
 */
export function directoryWorktree(directory: string, snapshot: Snapshot, branchPrefix = ''): DirectoryWorktree {
	const readState = withBranchPrefix(snapshot.readState, branchPrefix)
	const project = (slug: string) =>
		projectWorkspaceLaunch({
			timing: 'now',
			readState,
			selection: { excludedLocalPaths: new Set(), defaultLaunchRepositoryLocalPath: null },
			desktopAvailable: true,
			isInsideGitRepository: snapshot.isInsideGitRepository ?? false,
			directory,
			taskSlug: slug,
		})
	const probe = project('task')
	if (probe.kind === 'blocked') return { kind: 'unavailable', reason: sentence(probe.reason.message) }
	if (probe.kind !== 'ready') return { kind: 'unavailable', reason: null }
	return {
		kind: 'available',
		configured: readState.status === 'ready' && readState.snapshot.source === 'configured',
		repositories: probe.workspaceSpec.repos.length,
		plan: (slug) => {
			const projection = project(slug)
			if (projection.kind === 'ready')
				return {
					workspaceSpec: projection.workspaceSpec,
					defaultWorkingDirectory: projection.defaultWorkingDirectory,
				}
			throw new Error(projection.kind === 'blocked' ? projection.reason.message : 'No worktree to set up')
		},
	}
}

function withBranchPrefix(readState: LauncherWorkspaceReadState, prefix: string): LauncherWorkspaceReadState {
	if (
		readState.status !== 'ready' ||
		readState.snapshot.config.branchTemplate !== WORKSPACE_CONFIG_DEFAULTS.branchTemplate
	)
		return readState
	const branchTemplate = branchName(prefix, WORKSPACE_CONFIG_DEFAULTS.branchTemplate)
	return {
		...readState,
		snapshot: { ...readState.snapshot, config: { ...readState.snapshot.config, branchTemplate } },
	}
}

const IN_PLACE_KEY = 'hl-min-in-place-directories'
const inPlaceListeners = new Set<() => void>()
let inPlaceCache: { raw: string | null; directories: readonly string[] } = { raw: null, directories: [] }

export function readInPlaceDirectories(): readonly string[] {
	let raw: string | null = null
	try {
		raw = localStorage.getItem(IN_PLACE_KEY)
	} catch {
		return inPlaceCache.directories
	}
	if (raw === inPlaceCache.raw) return inPlaceCache.directories
	let directories: readonly string[] = []
	try {
		const parsed: unknown = raw ? JSON.parse(raw) : []
		if (Array.isArray(parsed)) directories = parsed.filter((entry): entry is string => typeof entry === 'string')
	} catch {
		// A damaged value means every directory gets worktrees again.
	}
	inPlaceCache = { raw, directories }
	return directories
}

export function subscribeInPlace(listener: () => void) {
	inPlaceListeners.add(listener)
	const onStorage = (event: StorageEvent) => {
		if (event.key === IN_PLACE_KEY) listener()
	}
	window.addEventListener('storage', onStorage)
	return () => {
		inPlaceListeners.delete(listener)
		window.removeEventListener('storage', onStorage)
	}
}

/** Chooses, for one directory, whether to edit it in place; every reader of `editInPlaceStream` follows. */
export function setEditInPlace(directory: string, next: boolean) {
	const rest = readInPlaceDirectories().filter((entry) => entry !== directory)
	const updated = next ? [directory, ...rest].slice(0, 100) : rest
	const raw = JSON.stringify(updated)
	inPlaceCache = { raw, directories: updated }
	try {
		localStorage.setItem(IN_PLACE_KEY, raw)
	} catch {
		// Storage is blocked; the choice lasts until reload.
	}
	for (const listener of inPlaceListeners) listener()
}

function sentence(text: string): string {
	return /[.?]$/.test(text) ? text : `${text}.`
}

// `useDirectoryWorktree(directory, hostId)` as a Stream: `null` while the configuration loads (the Model field starts
// there, `opaque<DirectoryWorktree | null>()`), then what the directory offers. It follows the local host id, the
// Settings → Git branch prefix and the query, and restarts when `directory` or `hostId` change: key the Subscription
// on both (primitives).
//   Subscription.make('directory-worktree', [directory, hostId], (directory, hostId) =>
//     directoryWorktreeStream(directory, hostId).pipe(Stream.map((worktree) => ChangedDirectoryWorktree({ worktree }))))
export const directoryWorktreeStream = (
	directory: string | null,
	hostId: string | null,
): Stream.Stream<DirectoryWorktree | null> =>
	Stream.zipLatestAll(
		localHostIdStream(),
		gitPrefsStream().pipe(
			Stream.map((prefs) => prefs.branchPrefix),
			Stream.changes,
		),
	).pipe(
		Stream.switchMap(([localHostId, branchPrefix]) => {
			const enabled = Boolean(directory) && isColocatedHost(localHostId, hostId) && isDesktop()
			return queryStream({
				queryKey: ['minimalist-directory-worktree', directory],
				queryFn: () => readDirectorySnapshot(directory ?? ''),
				enabled,
			}).pipe(
				Stream.map((query): DirectoryWorktree | null => {
					if (!enabled || !directory) {
						return { kind: 'unavailable', reason: null }
					}
					if (!query.data) {
						return query.isError ? { kind: 'unavailable', reason: null } : null
					}
					return directoryWorktree(directory, query.data, branchPrefix)
				}),
			)
		}),
	)

// `useEditInPlace(directory)`'s value as a Stream: whether you chose to edit this directory in place, now and after
// each change on this device or in another tab.
//   Subscription.make('edit-in-place', [directory], (directory) => editInPlaceStream(directory).pipe(Stream.map(ChangedInPlace)))
export const editInPlaceStream = (directory: string | null): Stream.Stream<boolean> =>
	storeStream({ subscribe: subscribeInPlace, read: readInPlaceDirectories }).pipe(
		Stream.map((directories) => directory !== null && directories.includes(directory)),
		Stream.changes,
	)

// `useEditInPlace(directory)`'s setter. Run it from `update`: `$.run(SetEditInPlace.make({ directory, inPlace: true }))`.
export const SetEditInPlace = Command.make(
	'app/minimalist/SetEditInPlace',
	{ args: { directory: Schema.String, inPlace: Schema.Boolean } },
	({ directory, inPlace }) =>
		Effect.sync(() => {
			setEditInPlace(directory, inPlace)
			return Component.noop
		}),
)
