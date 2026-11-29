import { Command, Component } from '@effect/ui'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { queryStream } from '@/effect-ui/query.ui'
import { isColocatedHost, localHostIdStream } from '@/hooks/use-colocated.ui'
import { isDesktop } from '@/lib/utils'

import {
	type DirectoryWorktree,
	directoryWorktree,
	readDirectorySnapshot,
	readInPlaceDirectories,
	setEditInPlace,
	subscribeInPlace,
} from './directory-worktree'
import { gitPrefsStream } from './git-prefs.ui'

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
