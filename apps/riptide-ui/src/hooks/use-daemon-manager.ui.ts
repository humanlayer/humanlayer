import type { DaemonLifecycleEvent } from '@humanlayer/riptide-electron-rpc'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { ORPCError } from '@orpc/client'
import { Data, Effect, Match, Stream } from 'effect'
import { createElement } from 'react'
import { toast } from 'sonner'

import { CodeLayerToastButtons } from '@/components/CodeLayerToastButtons'
import { ApiBridge } from '@/effect-ui/bridge-keys'
import type { readApi } from '@/effect-ui/query.ui'
import { readRouter } from '@/effect-ui/router.ui'
import { useLocalDaemonLaunchStore } from '@/hooks/stores/localDaemonLaunchStore'
import { applySavedLocalDaemonPolicy, whenLocalDaemonPolicySettled } from '@/hooks/stores/localDaemonPolicyStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { onDaemonLifecycleEvent, shouldStartManagedDaemon, startDaemon } from '@/integrations/desktop/daemon'
import { getHostId } from '@/integrations/desktop/host'
import { logger } from '@/lib/logger'
import { isDesktop } from '@/lib/utils'

export const DAEMON_LAUNCH_FAILED_TOAST_ID = 'daemon-launch-failed'

const NATIVE_LAUNCH_CANCELLED_PREFIX = 'Daemon launch cancelled'
const NATIVE_AUTH_FAILURE_PREFIX = 'Daemon authentication failed: '

export function isHandledElsewhere(error: unknown): boolean {
	if (error instanceof ORPCError) return error.code === 'UNAUTHORIZED'
	const message = error instanceof Error ? error.message : String(error)
	return message.startsWith(NATIVE_LAUNCH_CANCELLED_PREFIX) || message.startsWith(NATIVE_AUTH_FAILURE_PREFIX)
}

function retryDaemonLaunch() {
	toast.dismiss(DAEMON_LAUNCH_FAILED_TOAST_ID)
	useLocalDaemonLaunchStore.getState().retryLaunch()
}

// sonner is React, so the toast's buttons are the React `CodeLayerToastButtons`, made with `createElement`.
export function showDaemonLaunchFailedToast() {
	toast.error('Could not start the daemon on this device', {
		id: DAEMON_LAUNCH_FAILED_TOAST_ID,
		duration: Infinity,
		description: 'Tasks on this device wait until the daemon starts.',
		action: createElement(CodeLayerToastButtons, {
			action: { label: 'Retry', onClick: () => retryDaemonLaunch() },
			variant: 'error',
			toastId: DAEMON_LAUNCH_FAILED_TOAST_ID,
		}),
	})
}

/** The toasts for a daemon that died or failed to authenticate. */
export function handleDaemonLifecycleEvent(
	event: DaemonLifecycleEvent,
	navigate: (options: { to: '/auth/signin' }) => unknown,
) {
	logger.warn('Daemon died unexpectedly', event)

	Match.value(event).pipe(
		Match.tag('AuthenticationFailed', (event) => {
			const toastId = `daemon-auth-failure-${Date.now()}`
			toast.error('Daemon error', {
				id: toastId,
				duration: 8000,
				description: event.message,
				action: createElement(CodeLayerToastButtons, {
					action: {
						label: 'Sign in',
						onClick: () => {
							toast.dismiss(toastId)
							navigate({ to: '/auth/signin' })
						},
					},
					variant: 'error',
					toastId,
				}),
			})
		}),
		Match.tag('UnexpectedExit', () => {
			toast.warning('Coding agent stopped unexpectedly', {
				description: 'Attempting to restart...',
			})
		}),
		Match.tag('RestartFailed', () => {
			toast.error('Coding agent stopped unexpectedly', {
				description: 'Automatic restart failed. Please restart the app.',
			})
		}),
		Match.orElse(() => undefined),
	)
}

// `useDaemonManager()`, which had three effects, as a Command and two Subscription streams. The toasts and the failure
// classification are this file's own.

type RiptideApi = ReturnType<typeof readApi>

// What a launch step rejected with.
class DaemonLaunchError extends Data.TaggedError('DaemonLaunchError')<{ readonly cause: unknown }> {}

const step = <A>(run: () => Promise<A>) =>
	Effect.tryPromise({ try: run, catch: (cause) => new DaemonLaunchError({ cause }) })

// The first effect: runs once, before the startup stream below, so startup waits for the saved setting to apply.
// A Command body, issued from `init`.
export const applySavedDaemonPolicy = Effect.sync(() => {
	if (isDesktop()) {
		void applySavedLocalDaemonPolicy()
	}
})

// The second effect: toasts for a daemon that died or failed to authenticate, while the Subscription is declared.
// It emits nothing; declare it only where `isDesktop()` holds:
//   Subscription.make('daemon-lifecycle', daemonLifecycleStream())
export const daemonLifecycleStream = (): Stream.Stream<never> =>
	Stream.callback<never>(() =>
		Effect.acquireRelease(
			Effect.promise(() =>
				onDaemonLifecycleEvent((event) =>
					handleDaemonLifecycleEvent(event, (options) => {
						void readRouter().navigate(options)
					}),
				),
			),
			(unlisten) =>
				Effect.sync(() => {
					unlisten?.()
				}),
		),
	)

export interface DaemonStartInput {
	readonly userId: string
	readonly organizationId: string
	readonly syncForceMode: Parameters<typeof startDaemon>[3]
	readonly verifiedClaudePath: string | null
}

// The conditions the third effect checked before it started. Evaluate it when declaring the Subscription, from the
// auth data, the settings store and `useLocalDaemonLaunchStore`'s `launchAttempt`:
//   shouldStartDaemon({ localDaemonEnabled, isAuthLoading, userId: user?.id, organizationId })
export const shouldStartDaemon = (input: {
	readonly localDaemonEnabled: boolean
	readonly isAuthLoading: boolean
	readonly userId: string | undefined
	readonly organizationId: string | undefined
}): boolean =>
	shouldStartManagedDaemon() &&
	input.localDaemonEnabled &&
	!input.isAuthLoading &&
	Boolean(input.userId) &&
	Boolean(input.organizationId)

// The launch the third effect ran. The Rust side handles idempotency: a daemon already running for this user and
// organization comes back as it is. Stopping the stream is the effect's cleanup: it cancels the launch (nothing after
// a pending step runs) and dismisses the failure toast.
const initializeDaemon = (api: RiptideApi, input: DaemonStartInput) =>
	Effect.gen(function* () {
		const launch = useLocalDaemonLaunchStore.getState()
		toast.dismiss(DAEMON_LAUNCH_FAILED_TOAST_ID)
		launch.launchStarted()
		const hostId = yield* step(() => getHostId())
		if (!hostId) {
			launch.launchFailed()
			return
		}

		logger.info('Requesting daemon token', {
			userId: input.userId,
			organizationId: input.organizationId,
			hostId,
		})

		// The api object is recreated when organizationId changes, ensuring fresh tokens
		const { token } = yield* step(() => api.client.auth.daemon.token.create({ hostId }))

		logger.info('Received daemon token, starting daemon', {
			syncMode: input.syncForceMode,
		})

		// A turn-on may still be reopening the desktop gate; a turn-off may have happened meanwhile.
		yield* step(() => whenLocalDaemonPolicySettled())
		if (!useSettingsStore.getState().localDaemonEnabled) {
			return
		}

		// The desktop app returns existing daemon info if one is already running for this user+org
		const launchResult = yield* step(() =>
			startDaemon(token, input.userId, input.organizationId, input.syncForceMode, input.verifiedClaudePath),
		)
		if (!launchResult) {
			launch.launchFailed()
			return
		}
		launch.launchSucceeded()
		logger.info('Daemon availability confirmed', {
			outcome: launchResult.type,
			userId: input.userId,
			organizationId: input.organizationId,
			syncMode: input.syncForceMode,
		})
	}).pipe(
		Effect.catch((failure: DaemonLaunchError) =>
			Effect.sync(() => {
				const error = failure.cause
				const message = error instanceof Error ? error.message : String(error)
				logger.error('Failed to initialize daemon', { error: message })
				useLocalDaemonLaunchStore.getState().launchFailed()
				if (!isHandledElsewhere(error)) {
					showDaemonLaunchFailedToast()
				}
			}),
		),
	)

// The third effect: starts the daemon while the Subscription is declared. It restarts when the API client changes
// (the hook's `api` dependency); the rest of its dependencies are the Subscription's keys, so declare it as
//   shouldStartDaemon(...) && Subscription.make(
//     'daemon-start',
//     [userId, organizationId, syncForceMode, verifiedClaudePath, launchAttempt],
//     ([userId, organizationId, syncForceMode, verifiedClaudePath]) =>
//       daemonStartStream({ userId, organizationId, syncForceMode, verifiedClaudePath }),
//   )
// with `launchAttempt` from `zustandStream(useLocalDaemonLaunchStore, (state) => state.launchAttempt)`. The Subscription
// must also stop when `localDaemonEnabled` or `isAuthLoading` change, which `shouldStartDaemon` covers by not declaring it.
// A failed launch is reported through the toast and the launch store, never as a message.
export const daemonStartStream = (input: DaemonStartInput): Stream.Stream<never> =>
	bridgeStream(ApiBridge).pipe(
		Stream.switchMap((api) =>
			Stream.callback<never>(() =>
				Effect.addFinalizer(() =>
					Effect.sync(() => {
						toast.dismiss(DAEMON_LAUNCH_FAILED_TOAST_ID)
					}),
				).pipe(Effect.andThen(initializeDaemon(api, input).pipe(Effect.forkScoped))),
			),
		),
	)
