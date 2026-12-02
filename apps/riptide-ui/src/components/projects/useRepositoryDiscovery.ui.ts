import type { DiscoveredGitRepository } from '@humanlayer/riptide-electron-rpc'
import type { QueryObserverResult } from '@tanstack/react-query'
import { Effect, Stream } from 'effect'

import { queryStream, readQueryClient } from '@/effect-ui/query.ui'
import { validateDirectoryExists } from '@/integrations/desktop/filesystem'
import { discoverGitRepositories } from '@/integrations/desktop/repository-discovery'

export type RepositoryDiscoveryResult =
	| { readonly status: 'invalid'; readonly message: string }
	| { readonly status: 'ok'; readonly repositories: ReadonlyArray<DiscoveredGitRepository> }

export async function discoverRepositoryDirectory(
	directory: string,
	discover: (directory: string) => Promise<ReadonlyArray<DiscoveredGitRepository>>,
): Promise<RepositoryDiscoveryResult> {
	const path = directory.trim().replace(/\/+$/, '') || '/'

	let timer: ReturnType<typeof setTimeout> | undefined
	try {
		return await Promise.race([
			(async (): Promise<RepositoryDiscoveryResult> => {
				const validation = await validateDirectoryExists(path)
				if (!validation.valid)
					return { status: 'invalid', message: validation.error ?? 'Directory does not exist' }
				const repositories = await discover(path)
				return {
					status: 'ok',
					repositories,
				}
			})(),
			new Promise<RepositoryDiscoveryResult>((resolve) => {
				timer = setTimeout(
					() =>
						resolve({
							status: 'invalid',
							message: 'Repository discovery timed out. Check the desktop connection and try again.',
						}),
					15_000,
				)
			}),
		])
	} finally {
		clearTimeout(timer)
	}
}

export const REPOSITORY_DISCOVERY_DEBOUNCE_MS = 300
export const REPOSITORY_DISCOVERY_STALE_TIME_MS = 30_000

export const repositoryDiscoveryQueryKey = (trimmed: string) => [
	'project-repository-discovery',
	trimmed.replace(/\/+$/, '') || '/',
]

// `useRepositoryDiscovery(directory, discover)` as three pieces a component wires together, as the hook did with
// `useDebounce` and `useQuery`. The Model holds `debouncedDirectory` (start it at the initial directory, as `useDebounce`
// did) and `query` (`opaque<RepositoryDiscoveryQuery | undefined>()`, start `undefined`):
//   subscriptions: ({ model }) => [
//     Subscription.make('discovery-debounce', [model.directory], ([directory]) =>
//       debouncedDirectoryStream(directory).pipe(Stream.map((directory) => Message.DebouncedDirectory({ directory })))),
//     Subscription.make('discovery', [model.debouncedDirectory.trim()], ([trimmed]) =>
//       repositoryDiscoveryQueryStream(trimmed, discover).pipe(Stream.map((query) => Message.ChangedDiscovery({ query })))),
//   ]
// and the view reads `repositoryDiscoveryState({ directory, debouncedDirectory, query })`. `retry` is
// `retryRepositoryDiscovery(trimmed)` in a Command.

export interface RepositoryDiscoveryQuery {
	// The trimmed directory the query ran for: a result for another directory is not the current input's.
	readonly directory: string
	readonly query: QueryObserverResult<RepositoryDiscoveryResult>
}

export interface RepositoryDiscoveryState {
	readonly result: RepositoryDiscoveryResult | undefined
	readonly isChecking: boolean
}

// `useDebounce(directory, 300)`: the directory, once it has held still. A new directory restarts the Subscription.
export const debouncedDirectoryStream = (directory: string): Stream.Stream<string> =>
	Stream.fromEffect(Effect.sleep(`${REPOSITORY_DISCOVERY_DEBOUNCE_MS} millis`).pipe(Effect.as(directory)))

export const repositoryDiscoveryQueryStream = (
	trimmedDirectory: string,
	discover: (directory: string) => Promise<ReadonlyArray<DiscoveredGitRepository>> = discoverGitRepositories,
): Stream.Stream<RepositoryDiscoveryQuery> =>
	queryStream<RepositoryDiscoveryResult>({
		queryKey: repositoryDiscoveryQueryKey(trimmedDirectory),
		queryFn: () => discoverRepositoryDirectory(trimmedDirectory, discover),
		staleTime: REPOSITORY_DISCOVERY_STALE_TIME_MS,
		retry: false,
		enabled: trimmedDirectory.length > 0,
	}).pipe(Stream.map((query) => ({ directory: trimmedDirectory, query })))

export const repositoryDiscoveryState = (input: {
	readonly directory: string
	readonly debouncedDirectory: string
	readonly query: RepositoryDiscoveryQuery | undefined
}): RepositoryDiscoveryState => {
	const trimmed = input.debouncedDirectory.trim()
	const matchesCurrentInput = trimmed === input.directory.trim()
	const current = input.query !== undefined && input.query.directory === trimmed ? input.query.query : undefined
	const isChecking =
		input.directory.trim().length > 0 && (!matchesCurrentInput || current === undefined || current.isPending)
	if (!matchesCurrentInput || isChecking) {
		return { result: undefined, isChecking }
	}
	if (current?.isError === true) {
		return {
			result: {
				status: 'invalid',
				message: 'Could not search this directory. Check that it is accessible on this computer.',
			},
			isChecking,
		}
	}
	return { result: current?.data, isChecking }
}

// `retry()` of the hook: refetch the query of the directory that was last searched.
export const retryRepositoryDiscovery = (debouncedDirectory: string): Effect.Effect<void> =>
	Effect.promise(() =>
		readQueryClient().refetchQueries({
			queryKey: repositoryDiscoveryQueryKey(debouncedDirectory.trim()),
			exact: true,
		}),
	)
