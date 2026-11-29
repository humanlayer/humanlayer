import type { Html } from '@effect/ui/html'
import { Data, Effect } from 'effect'

import {
	type TaskRepositorySourceSetupDialogWiredProps,
	TaskRepositorySourceSetupDialogWired,
} from '@/components/RepositorySourceSetupDialog.ui'
import { readApi, readQueryClient } from '@/effect-ui/query.ui'
import { isRepositorySourcesRequiredError, missingRepositorySources } from '@/lib/repository-sources'

// `useRepositorySourceLaunchGuard()`, as a Command body plus a view function. The hook's `pending` state is the
// Model's: hold a `PendingRepositorySourceLaunch<E> | null` (`opaque<...>()`), set it from `NeedsSources` and clear it
// when the dialog emits.
//
//   - `guardProjectSessionLaunch({ taskId, hostId, launch })` is the hook's `guardProjectSessionLaunch`. `launch` is
//     the work the hook took as a callback, now an Effect that fails with the error the launch rejected with (use
//     `Effect.tryPromise({ try, catch: (error) => error })` so `isRepositorySourcesRequiredError` still sees it).
//     It resolves `Launched` when the launch ran, `NeedsSources` when the dialog must open first.
//   - On the dialog's `Saved`: clear `pending`, then run `guardProjectSessionLaunch` again with that same
//     `taskId`, `hostId` and `launch`, as the hook's `onSaved` did. On `Cancelled`: clear `pending`.
//   - `repositorySourceSetupDialog(h, { pending, onCancelled, onSaved })` draws the dialog (or `null`).

export interface GuardedTaskLaunch<E> {
	readonly taskId: string
	readonly hostId: string
	readonly launch: Effect.Effect<void, E>
}

export type PendingRepositorySourceLaunch<E> = GuardedTaskLaunch<E> & {
	readonly repositories: TaskRepositorySourceSetupDialogWiredProps['repositories']
}

type LaunchGuardOutcomeOf<E> = Data.TaggedEnum<{
	Launched: {}
	NeedsSources: { readonly pending: PendingRepositorySourceLaunch<E> }
}>
export type LaunchGuardOutcome<E> = Data.TaggedEnum.Kind<LaunchGuardOutcomeDef, E>
interface LaunchGuardOutcomeDef extends Data.TaggedEnum.WithGenerics<1> {
	readonly taggedEnum: LaunchGuardOutcomeOf<this['A']>
}
export const LaunchGuardOutcome = Data.taggedEnum<LaunchGuardOutcomeDef>()

class RepositorySourcePreflightFailed extends Data.TaggedError('RepositorySourcePreflightFailed')<{
	readonly cause: unknown
}> {}

// The hook's `requireSources`: the repositories to ask about, or null when nothing is missing.
const requireSources = <E>(launch: GuardedTaskLaunch<E>) =>
	Effect.tryPromise({
		try: async () => {
			const options = readApi().queryClient.projectWorkspaces.repositorySources.get.queryOptions({
				input: { taskId: launch.taskId, hostId: launch.hostId },
			})
			const result = await readQueryClient().fetchQuery(options)
			if (result.placementExists || missingRepositorySources(result.sources).length === 0) {
				return null
			}
			return { ...launch, repositories: result.repositories } satisfies PendingRepositorySourceLaunch<E>
		},
		catch: (cause) => new RepositorySourcePreflightFailed({ cause }),
	})

// Preflights the task against its immutable workspace snapshot, then runs the launch. A launch that the server
// rejects for missing sources is checked again, so the dialog holds the repositories creation checked.
export const guardProjectSessionLaunch = <E>(
	launch: GuardedTaskLaunch<E>,
): Effect.Effect<LaunchGuardOutcome<E>, E | RepositorySourcePreflightFailed> =>
	// Creation repeats the check authoritatively. Do not block on a transient preflight read.
	requireSources(launch).pipe(
		Effect.catch(() => Effect.succeed(null)),
		Effect.flatMap((pending): Effect.Effect<LaunchGuardOutcome<E>, E | RepositorySourcePreflightFailed> => {
			if (pending !== null) {
				return Effect.succeed(LaunchGuardOutcome.NeedsSources({ pending }))
			}
			return launch.launch.pipe(
				Effect.map((): LaunchGuardOutcome<E> => LaunchGuardOutcome.Launched()),
				Effect.catch((error) => {
					if (!isRepositorySourcesRequiredError(error)) {
						return Effect.fail(error)
					}
					// The authoritative guard won a race with preflight. Re-read the immutable workspace
					// membership so the recovery dialog contains the exact repositories creation checked.
					return requireSources(launch).pipe(
						Effect.flatMap((recovered) => {
							if (recovered !== null) {
								return Effect.succeed(LaunchGuardOutcome.NeedsSources({ pending: recovered }))
							}
							// Another launch may have inserted the placement while we re-read. In that case no
							// prompt is needed, but this launch still needs to be submitted.
							return launch.launch.pipe(
								Effect.map((): LaunchGuardOutcome<E> => LaunchGuardOutcome.Launched()),
							)
						}),
					)
				}),
			)
		}),
	)

// `repositorySourceSetupDialog`: the dialog while a launch waits for sources, `null` otherwise. The dialog's own
// `Saved` is the hook's `onSaved`, and `Cancelled` its `onCancel`.
export const repositorySourceSetupDialog = <Msg, E>(
	h: Html.H<Msg>,
	input: {
		readonly pending: PendingRepositorySourceLaunch<E> | null
		readonly onCancelled: Msg
		readonly onSaved: Msg
	},
) =>
	input.pending
		? TaskRepositorySourceSetupDialogWired(h, {
				key: `${input.pending.taskId}:${input.pending.hostId}`,
				props: {
					taskId: input.pending.taskId,
					repositories: input.pending.repositories,
					hostId: input.pending.hostId,
				},
				onEmit: { Cancelled: () => input.onCancelled, Saved: () => input.onSaved },
			})
		: null
