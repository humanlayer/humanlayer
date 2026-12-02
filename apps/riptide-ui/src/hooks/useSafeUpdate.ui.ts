import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Data, Effect, Stream } from 'effect'

import type { SyncContextValue } from '@/components/providers/SyncProvider.ui'
import { SyncBridge } from '@/effect-ui/bridge-keys'
import { captureException } from '@/integrations/sentry/sentry'
import { logger } from '@/lib/logger'

import type { UpgradeAffectedSessionCount } from './live-queries/useUpgradeAffectedSessionCount.ui'
import { startUpdateInstall } from './use-update.ui'
import { type SessionActionsUser, sessionActions } from './useSessionActions.ui'

const INTERRUPT_SETTLEMENT_TIMEOUT_MS = 10_000

export class SessionShutdownError extends Error {
	constructor(cause: unknown) {
		super('Failed to interrupt active sessions', { cause })
		this.name = 'SessionShutdownError'
	}
}

export function waitForInterruptSettlement(
	sessionsCollection: SyncContextValue['sessionsCollection'],
	sessionIds: string[],
): Promise<void> {
	const haveSessionsSettled = () =>
		sessionIds.every((sessionId) => sessionsCollection.state.get(sessionId)?.status !== 'interrupt_requested')

	if (haveSessionsSettled()) return Promise.resolve()

	return new Promise((resolve) => {
		let finished = false
		let unsubscribe: (() => void) | undefined
		const finish = () => {
			if (finished) return
			finished = true
			clearTimeout(timeoutId)
			unsubscribe?.()
			resolve()
		}
		const timeoutId = setTimeout(finish, INTERRUPT_SETTLEMENT_TIMEOUT_MS)
		const subscription = sessionsCollection.subscribeChanges(
			() => {
				if (haveSessionsSettled()) finish()
			},
			{ includeInitialState: false },
		)
		unsubscribe = () => subscription.unsubscribe()

		if (finished) unsubscribe()
		else if (haveSessionsSettled()) finish()
	})
}

// `useSafeUpdate({ onShutdownError })` as a Model value, pure functions and two stream Commands. Its two mutations'
// state is `SafeUpdateState` (`opaque<SafeUpdateState>()`, start from `initialSafeUpdateState`). What the hook read:
//   - `update`, `isDownloading`: `UpdateProvider`'s shared value (`./use-update.ui`); `hasUpdate` is `update !== null`.
//   - `localHostId`: `localHostIdStream()` (`./use-colocated.ui`); `userId`: the auth user's id (`AuthBridge`).
//   - `affected`: `upgradeAffectedSessionCountStream({ userId, localHostId, enabled: hasUpdate })`
//     (`./live-queries/useUpgradeAffectedSessionCount.ui`), `opaque<UpgradeAffectedSessionCount>()`.
//   - `user`: `userInfoStream()` (`./useUserInfo.ui`), which `useSessionActions()` read to interrupt sessions.
// `safeUpdateView(...)` is the hook's return value without `confirm` and `force`. Those are two stream Commands
// (`stream: true`), each gated by what the hook checked first:
//   confirm: `canConfirmSafeUpdate(view)` then `safeUpdateInstall(...)`;  force: `canForceUpdate(view)` then `forceUpdateInstall(...)`.
// Fold every event into the Model with `applySafeUpdateEvent`. The install runs the provider's own install mutation
// (`startUpdateInstall`), not a message to `UpdateProvider`, so the provider's `isDownloading` does not show it: the
// view's `isDownloading` is the provider's OR this hook's own install phase.

type Progress = 'idle' | 'interrupting' | 'installing' | 'failed' | 'shutdown-failed' | 'done'

export interface SafeUpdateState {
	readonly safe: Progress
	readonly force: Progress
}

export const initialSafeUpdateState: SafeUpdateState = { safe: 'idle', force: 'idle' }

export type SafeUpdateEvent = Data.TaggedEnum<{
	// `mutate` on the safe path: interrupts first when there are sessions to stop, else straight to the install.
	StartedSafe: { readonly interrupting: boolean }
	InterruptedSessions: {}
	InstalledSafe: {}
	FailedShutdown: {}
	FailedSafeInstall: {}
	StartedForce: {}
	InstalledForce: {}
	FailedForce: {}
}>
export const SafeUpdateEvent = Data.taggedEnum<SafeUpdateEvent>()

export const applySafeUpdateEvent = (state: SafeUpdateState, event: SafeUpdateEvent): SafeUpdateState =>
	SafeUpdateEvent.$match(event, {
		StartedSafe: ({ interrupting }): SafeUpdateState => ({
			...state,
			safe: interrupting ? 'interrupting' : 'installing',
		}),
		InterruptedSessions: (): SafeUpdateState => ({ ...state, safe: 'installing' }),
		InstalledSafe: (): SafeUpdateState => ({ ...state, safe: 'done' }),
		FailedShutdown: (): SafeUpdateState => ({ ...state, safe: 'shutdown-failed' }),
		FailedSafeInstall: (): SafeUpdateState => ({ ...state, safe: 'failed' }),
		StartedForce: (): SafeUpdateState => ({ ...state, force: 'installing' }),
		InstalledForce: (): SafeUpdateState => ({ ...state, force: 'done' }),
		FailedForce: (): SafeUpdateState => ({ ...state, force: 'failed' }),
	})

export interface SafeUpdateView {
	readonly affectedSessionCount: number
	readonly affectedSessionIds: readonly string[]
	readonly isLoading: boolean
	readonly isReady: boolean
	readonly isError: boolean
	readonly shutdownError: boolean
	/** The install itself failed, not the interrupts before it. */
	readonly installError: boolean
	readonly isInterruptingSessions: boolean
	readonly isDownloading: boolean
	readonly closeDisabled: boolean
	readonly confirmDisabled: boolean
}

const isPending = (progress: Progress) => progress === 'interrupting' || progress === 'installing'

export const safeUpdateView = (input: {
	readonly state: SafeUpdateState
	readonly isDownloading: boolean
	readonly affected: UpgradeAffectedSessionCount
}): SafeUpdateView => {
	const { state, affected } = input
	const { affectedSessionCount, affectedSessionIds, isLoading, isReady, isError } = affected
	const shutdownError = state.safe === 'shutdown-failed'
	const isDownloading = input.isDownloading || state.safe === 'installing' || state.force === 'installing'
	const isInterruptingSessions = state.safe === 'interrupting' && !isDownloading && affectedSessionIds.length > 0
	const closeDisabled = isDownloading || isPending(state.safe) || isPending(state.force)
	const confirmDisabled = closeDisabled || !isReady || isError
	return {
		affectedSessionCount,
		affectedSessionIds,
		isLoading,
		isReady,
		isError,
		shutdownError,
		installError: (!shutdownError && state.safe === 'failed') || state.force === 'failed',
		isInterruptingSessions,
		isDownloading,
		closeDisabled,
		confirmDisabled,
	}
}

// `confirm`'s guard.
export const canConfirmSafeUpdate = (view: SafeUpdateView): boolean => !view.confirmDisabled

// `force`'s guard.
export const canForceUpdate = (view: SafeUpdateView): boolean => view.shutdownError && !view.closeDisabled

// The hook's `mutationFn`'s interrupt half: every interrupt must persist, then the sessions must leave
// `interrupt_requested` (or the settlement timeout passes).
const interruptSessions = (
	user: SessionActionsUser,
	sessionIds: readonly string[],
): Effect.Effect<void, SessionShutdownError> =>
	Effect.gen(function* () {
		const sync = readBridge(SyncBridge)
		if (sync === null) {
			return yield* Effect.die(new Error('useSync must be used within a SyncProvider'))
		}
		const persisted = yield* Effect.promise(() =>
			Promise.allSettled(
				sessionIds.map((sessionId) => {
					try {
						return sessionActions(user).interruptSession({ sessionId }).isPersisted.promise
					} catch (error) {
						return Promise.reject(error)
					}
				}),
			),
		)
		const failedResult = persisted.find((result) => result.status === 'rejected')
		if (failedResult?.status === 'rejected') {
			return yield* Effect.fail(new SessionShutdownError(failedResult.reason))
		}
		yield* Effect.promise(() => waitForInterruptSettlement(sync.sessionsCollection, [...sessionIds]))
	})

// The hook's `onError` for a shutdown failure.
const reportShutdownFailure = (
	error: SessionShutdownError,
	sessionIds: readonly string[],
	onShutdownError: (() => void) | undefined,
): Effect.Effect<void> =>
	Effect.sync(() => {
		const cause = error.cause
		const errorToReport = cause instanceof Error ? cause : new Error(String(cause))
		onShutdownError?.()
		logger.error({ error: cause, sessionIds }, 'Failed to interrupt active sessions before update')
		captureException(errorToReport, {
			tags: { error_type: 'upgrade_session_interruption_failed' },
			extra: { action: 'interruptSessionsForUpdate', affectedCount: sessionIds.length },
		})
	})

// `confirm`'s mutation: events as it goes, then the stream ends. `sessionIds` is `affectedSessionIds` at the click.
export const safeUpdateInstall = (input: {
	readonly user: SessionActionsUser
	readonly sessionIds: readonly string[]
	readonly hasUpdate: boolean
	readonly onShutdownError?: () => void
}): Stream.Stream<SafeUpdateEvent> => {
	const { user, sessionIds, hasUpdate, onShutdownError } = input
	const install = Stream.fromEffect(
		startUpdateInstall(hasUpdate).pipe(
			Effect.match({
				onSuccess: (): SafeUpdateEvent => SafeUpdateEvent.InstalledSafe(),
				onFailure: (): SafeUpdateEvent => SafeUpdateEvent.FailedSafeInstall(),
			}),
		),
	)
	const interrupt = Stream.fromEffect(
		interruptSessions(user, sessionIds).pipe(
			Effect.as<SafeUpdateEvent>(SafeUpdateEvent.InterruptedSessions()),
			Effect.catch((error) =>
				reportShutdownFailure(error, sessionIds, onShutdownError).pipe(
					Effect.as<SafeUpdateEvent>(SafeUpdateEvent.FailedShutdown()),
				),
			),
		),
	)
	const interruptThenInstall = interrupt.pipe(
		Stream.flatMap((event) =>
			SafeUpdateEvent.$is('InterruptedSessions')(event)
				? Stream.concat(Stream.make(event), install)
				: Stream.make(event),
		),
	)
	return Stream.make(SafeUpdateEvent.StartedSafe({ interrupting: sessionIds.length > 0 })).pipe(
		Stream.concat(sessionIds.length > 0 ? interruptThenInstall : install),
	)
}

// `force`'s mutation: the install without the interrupts.
export const forceUpdateInstall = (hasUpdate: boolean): Stream.Stream<SafeUpdateEvent> =>
	Stream.make(SafeUpdateEvent.StartedForce()).pipe(
		Stream.concat(
			Stream.fromEffect(
				startUpdateInstall(hasUpdate).pipe(
					Effect.match({
						onSuccess: (): SafeUpdateEvent => SafeUpdateEvent.InstalledForce(),
						onFailure: (): SafeUpdateEvent => SafeUpdateEvent.FailedForce(),
					}),
				),
			),
		),
	)
