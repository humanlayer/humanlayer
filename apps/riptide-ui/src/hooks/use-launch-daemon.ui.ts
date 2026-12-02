import type { DaemonLaunchResult } from '@humanlayer/riptide-electron-rpc'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Data, Duration, Effect, Queue, Stream } from 'effect'

import { isDaemonRunning, shouldStartManagedDaemon, startDaemon, stopDaemon } from '@/integrations/desktop/daemon'
import { getHostId } from '@/integrations/desktop/host'

import { useAgentConnectionsStore } from './stores/agentConnectionsStore'
import { whenLocalDaemonPolicySettled } from './stores/localDaemonPolicyStore'
import { useSettingsStore } from './stores/settingsStore'

export type LaunchDaemonStatus = 'idle' | 'starting' | 'waiting-for-host' | 'success' | 'error'

export interface LaunchDaemonState {
	status: LaunchDaemonStatus
	outputLines: string[]
	targetHostId: string | null
	errorMessage: string | null
	hostWaitExpired: boolean
}

interface ExecuteLaunchDaemonArgs {
	tokenFactory: (hostId: string) => Promise<{ token: string }>
	userId: string | null
	organizationId: string | null
	syncMode: 'auto' | 'electric' | 'query'
	verifiedClaudePath: string | null
	appendLine: (line: string) => void
	dependencies?: LaunchDaemonDependencies
}

interface LaunchDaemonDependencies {
	getHostId: () => Promise<string | null>
	isDaemonRunning: (userId: string, organizationId: string) => Promise<boolean>
	stopDaemon: (userId: string, organizationId: string) => Promise<boolean>
	startDaemon: (
		token: string,
		userId: string,
		organizationId: string,
		syncMode: 'auto' | 'electric' | 'query',
		verifiedClaudePath: string | null,
	) => Promise<DaemonLaunchResult | null>
	/** Reads the saved local daemon setting at call time. Defaults to the settings store. */
	isLocalDaemonEnabled?: () => boolean
	/** Waits for pending local daemon setting changes to reach the desktop app. */
	whenPolicySettled?: () => Promise<void>
}

export interface UseLaunchDaemonOptions {
	syncMode: 'auto' | 'electric' | 'query'
	tokenFactory: (hostId: string) => Promise<{ token: string }>
	userId: string | null
	organizationId: string | null
	dependencies?: LaunchDaemonDependencies
}

const DEFAULT_DEPENDENCIES: LaunchDaemonDependencies = {
	getHostId,
	isDaemonRunning,
	stopDaemon,
	startDaemon,
}

const HOST_ONLINE_SUCCESS_LINE = 'Host reported online. Daemon launch complete.'
export const HOST_ONLINE_TIMEOUT_SECONDS = 60
const HOST_ONLINE_TIMEOUT_LINE = `Host did not report online within ${HOST_ONLINE_TIMEOUT_SECONDS} seconds.`
const HOST_ONLINE_TIMEOUT_MESSAGE = `Could not start the daemon. This host did not come online within ${HOST_ONLINE_TIMEOUT_SECONDS} seconds. Relaunch the daemon to try again.`
const LOCAL_DAEMON_DISABLED_MESSAGE =
	'Could not start the daemon. The local daemon is turned off. Turn it on in Settings -> Hosts -> Advanced.'
const STOP_UNRESPONSIVE_DAEMON_MESSAGE =
	'Could not stop the unresponsive daemon. Quit and reopen HumanLayer to restart it.'

export function createInitialLaunchDaemonState(): LaunchDaemonState {
	return {
		status: 'idle',
		outputLines: [],
		targetHostId: null,
		errorMessage: null,
		hostWaitExpired: false,
	}
}

export function applyHostOnlineSignal(state: LaunchDaemonState, isHostOnline: boolean): LaunchDaemonState {
	if (!isHostOnline || state.status !== 'waiting-for-host') {
		return state
	}

	return {
		...state,
		status: 'success',
		errorMessage: null,
		outputLines: [...state.outputLines, HOST_ONLINE_SUCCESS_LINE],
	}
}

export function expireHostWait(state: LaunchDaemonState): LaunchDaemonState {
	if (state.status !== 'waiting-for-host') {
		return state
	}

	return { ...state, hostWaitExpired: true }
}

export function applyHostWaitTimeout(state: LaunchDaemonState): LaunchDaemonState {
	if (state.status !== 'waiting-for-host' || !state.hostWaitExpired) {
		return state
	}

	return {
		...state,
		status: 'error',
		errorMessage: HOST_ONLINE_TIMEOUT_MESSAGE,
		outputLines: [...state.outputLines, HOST_ONLINE_TIMEOUT_LINE],
	}
}

export async function executeLaunchDaemon({
	tokenFactory,
	userId,
	organizationId,
	syncMode,
	verifiedClaudePath,
	appendLine,
	dependencies = DEFAULT_DEPENDENCIES,
}: ExecuteLaunchDaemonArgs): Promise<{ targetHostId: string }> {
	if (!userId) {
		throw new Error('Unable to launch daemon: missing user ID.')
	}

	if (!organizationId) {
		throw new Error('Unable to launch daemon: missing organization ID.')
	}

	const isLocalDaemonEnabled =
		dependencies.isLocalDaemonEnabled ?? (() => useSettingsStore.getState().localDaemonEnabled)
	if (!isLocalDaemonEnabled()) {
		throw new Error(LOCAL_DAEMON_DISABLED_MESSAGE)
	}

	appendLine('Resolving local host identity...')
	const hostId = await dependencies.getHostId()
	if (!hostId) {
		throw new Error('Unable to resolve local host ID')
	}

	appendLine('Requesting daemon token...')
	const { token } = await tokenFactory(hostId)
	if (!token) {
		throw new Error('Daemon token request returned no token')
	}

	if (await dependencies.isDaemonRunning(userId, organizationId)) {
		appendLine('Stopping unresponsive daemon...')
		const stopped = await dependencies.stopDaemon(userId, organizationId)
		if (!stopped) {
			throw new Error(STOP_UNRESPONSIVE_DAEMON_MESSAGE)
		}
	}

	await (dependencies.whenPolicySettled ?? whenLocalDaemonPolicySettled)()
	// The setting can change while the token request is in flight.
	if (!isLocalDaemonEnabled()) {
		throw new Error(LOCAL_DAEMON_DISABLED_MESSAGE)
	}

	appendLine('Starting daemon process...')
	const launchResult = await dependencies.startDaemon(token, userId, organizationId, syncMode, verifiedClaudePath)
	if (launchResult === null) {
		throw new Error('Daemon launch returned no result')
	}

	return { targetHostId: hostId }
}

// `useLaunchDaemon(options)`, as pure reducers, two streams and one stream Command. The hook's `state` is the Model's
// `LaunchDaemonState` (`opaque<LaunchDaemonState>()`, start from `createInitialLaunchDaemonState()` above;
// `reset` is that function too). `executeLaunchDaemon` and the state helpers are above.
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
//     and handle it with `expireHostWait(state)` from above. It stops by itself when the status changes,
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
