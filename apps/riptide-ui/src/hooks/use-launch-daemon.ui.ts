import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Data, Duration, Effect, Queue, Stream } from 'effect'

import { shouldStartManagedDaemon } from '@/integrations/desktop/daemon'

import { useAgentConnectionsStore } from './stores/agentConnectionsStore'
import { useSettingsStore } from './stores/settingsStore'
import {
	applyHostOnlineSignal,
	applyHostWaitTimeout,
	executeLaunchDaemon,
	HOST_ONLINE_TIMEOUT_SECONDS,
	type LaunchDaemonState,
	type UseLaunchDaemonOptions,
} from './use-launch-daemon'

// `useLaunchDaemon(options)`, as pure reducers, two streams and one stream Command. The hook's `state` is the Model's
// `LaunchDaemonState` (`opaque<LaunchDaemonState>()`, start from `createInitialLaunchDaemonState()` in the hook file;
// `reset` is that function too). `executeLaunchDaemon` and the state helpers stay the hook file's.
//
// Wire a consumer like this:
//   - `verifiedClaudePathStream()` and `localDaemonEnabledStream()` are the hook's two store reads. `userInfoStream()`
//     (`../useUserInfo.ui`) is its `dbOrganizationId`.
//   - `hostOnlineIdentity(...)` is the argument the hook gave `useIsHostOnline`; pass it to `isHostOnlineStream`
//     (`./live-queries/use-is-host-online.ui`), keyed on its three fields. With no identity that stream reports online,
//     as the hook did.
//   - `launchDaemonView(state, isHostOnline)` is the hook's `state`, with the online signal and the timeout applied;
//     `isLaunchDaemonRunning(view)` its `isRunning`; `canLaunchDaemon(...)` its `canLaunch`.
//   - `launch`: when `canLaunchDaemon` holds, set `beginLaunch(state)` and issue `launchDaemon(...)`; fold each event
//     into the Model with `applyLaunchEvent`.
//   - While `state.status === 'waiting-for-host'`, declare the Subscription
//       Subscription.make('hostWait', [state.targetHostId], () => hostWaitExpiryStream().pipe(Stream.map(toExpired)))
//     and handle it with `expireHostWait(state)` from the hook file. It stops by itself when the status changes,
//     which is the hook's `clearTimeout` on launch and reset.

// `verifiedClaudePath`: the path of the ready Claude connection.
export const verifiedClaudePathStream = (): Stream.Stream<string | null> =>
	zustandStream(
		useAgentConnectionsStore,
		(store) =>
			store.agentConnections.find((connection) => connection.agent === 'claude' && connection.status === 'ready')
				?.path ?? null,
	)

export const localDaemonEnabledStream = (): Stream.Stream<boolean> =>
	zustandStream(useSettingsStore, (store) => store.localDaemonEnabled)

export const hostOnlineIdentity = (input: {
	readonly targetHostId: string | null
	readonly dbOrganizationId: string | undefined
	readonly userId: string | null
}) =>
	input.targetHostId && input.dbOrganizationId && input.userId
		? { hostId: input.targetHostId, organizationId: input.dbOrganizationId, userId: input.userId }
		: undefined

// The hook's `stateWithOnlineSignal`.
export const launchDaemonView = (state: LaunchDaemonState, isHostOnline: boolean): LaunchDaemonState =>
	applyHostWaitTimeout(applyHostOnlineSignal(state, isHostOnline))

// The hook's `isRunning`, on the view.
export const isLaunchDaemonRunning = (view: LaunchDaemonState): boolean =>
	view.status === 'starting' || view.status === 'waiting-for-host'

// The hook's `canLaunch`. Call it when `launch` is requested (it reads the desktop capability at that time).
export const canLaunchDaemon = (input: {
	readonly userId: UseLaunchDaemonOptions['userId']
	readonly organizationId: UseLaunchDaemonOptions['organizationId']
	readonly localDaemonEnabled: boolean
	readonly isRunning: boolean
}): boolean =>
	Boolean(input.userId && input.organizationId && input.localDaemonEnabled && shouldStartManagedDaemon()) &&
	!input.isRunning

// What the hook's `launch` set before it started.
export const beginLaunch = (state: LaunchDaemonState): LaunchDaemonState => ({
	...state,
	status: 'starting',
	outputLines: [],
	targetHostId: null,
	errorMessage: null,
	hostWaitExpired: false,
})

export type LaunchDaemonEvent = Data.TaggedEnum<{
	Line: { readonly line: string }
	Launched: { readonly targetHostId: string }
	Failed: { readonly message: string }
}>
export const LaunchDaemonEvent = Data.taggedEnum<LaunchDaemonEvent>()

// What `executeLaunchDaemon` rejected with.
class LaunchDaemonRejected extends Data.TaggedError('LaunchDaemonRejected')<{ readonly cause: unknown }> {}

// The hook's `appendLine`, its success branch and its catch branch, as one reducer over the events of `launchDaemon`.
export const applyLaunchEvent = (state: LaunchDaemonState, event: LaunchDaemonEvent): LaunchDaemonState =>
	LaunchDaemonEvent.$match(event, {
		Line: ({ line }): LaunchDaemonState => ({ ...state, outputLines: [...state.outputLines, line] }),
		Launched: ({ targetHostId }): LaunchDaemonState => ({
			...state,
			status: 'waiting-for-host',
			targetHostId,
			errorMessage: null,
			outputLines: [...state.outputLines, `Waiting for host ${targetHostId.slice(0, 8)} to appear online...`],
		}),
		Failed: ({ message }): LaunchDaemonState => ({
			...state,
			status: 'error',
			errorMessage: message,
			outputLines: [...state.outputLines, `Launch failed: ${message}`],
		}),
	})

// The hook's `launch` body after its guard, as a stream Command (`stream: true`): every output line as it happens,
// then `Launched` or `Failed`, and the stream ends. The options are the hook's own.
export const launchDaemon = (input: {
	readonly options: UseLaunchDaemonOptions
	readonly verifiedClaudePath: string | null
}): Stream.Stream<LaunchDaemonEvent> =>
	Stream.callback<LaunchDaemonEvent>((queue) => {
		const emit = (event: LaunchDaemonEvent) =>
			Effect.sync(() => {
				Queue.offerUnsafe(queue, event)
			})
		const { options, verifiedClaudePath } = input
		return Effect.tryPromise({
			try: () =>
				executeLaunchDaemon({
					tokenFactory: options.tokenFactory,
					userId: options.userId,
					organizationId: options.organizationId,
					syncMode: options.syncMode,
					verifiedClaudePath,
					appendLine: (line) => {
						Queue.offerUnsafe(queue, LaunchDaemonEvent.Line({ line }))
					},
					dependencies: options.dependencies,
				}),
			catch: (cause) => new LaunchDaemonRejected({ cause }),
		}).pipe(
			Effect.matchEffect({
				onSuccess: ({ targetHostId }) => emit(LaunchDaemonEvent.Launched({ targetHostId })),
				onFailure: ({ cause }) =>
					emit(LaunchDaemonEvent.Failed({ message: cause instanceof Error ? cause.message : String(cause) })),
			}),
			Effect.andThen(
				Effect.sync(() => {
					Queue.endUnsafe(queue)
				}),
			),
			Effect.forkScoped,
		)
	})

// The hook's `setTimeout(expireHostWait, 60s)`: emits once after the timeout.
export const hostWaitExpiryStream = (): Stream.Stream<void> =>
	Stream.fromEffect(Effect.sleep(Duration.seconds(HOST_ONLINE_TIMEOUT_SECONDS)))
