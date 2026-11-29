import { heldStream, storeStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'
import { toast } from 'sonner'

import { isRepositorySourcesRequiredError } from '@/lib/repository-sources'
import type { LauncherV3Command } from '@/modules/launcher-v3/launcher-v3-form'
import {
	launchTask,
	type LauncherV3LaunchResult,
	type LauncherV3Operation,
} from '@/modules/launcher-v3/launcher-v3-launch'

import {
	definiteFailureState,
	IDLE_STATE,
	stateForOperation,
	waitForRecoveryAction,
	type ActiveAttempt,
	type AdapterState,
	type LauncherV3LaunchAdapterDependencies,
	type RecoveryAction,
} from './useLauncherV3LaunchAdapter'

// What `useLauncherV3LaunchAdapter(dependencies)` returned, as one object built once (in a component's `init`, kept in the Model with `opaque<LauncherV3LaunchAdapter>()`), the way `createLauncherV3DraftController` is.
//   `read` / `subscribe`: the progress state (`steps`, `recovery`), the hook's `operations` without its callbacks.
//   `onSubmit(command)`: the launch loop; run it in a Command with `Effect.promise`.
//   `onRetry` / `onSkip` / `onReset`: the three recovery clicks; call them inside a Command.
//   `setDependencies(dependencies)`: the hook read the latest dependencies on every render (`dependenciesRef.current = dependencies`); call this from a Command whenever they change.
//   `attach()`: the hook's mount effect. Returns the cleanup. Hold it for as long as the launcher is on screen (see `launcherV3LaunchAdapterAttachedStream`).
export interface LauncherV3LaunchAdapter {
	readonly read: () => AdapterState
	readonly subscribe: (changed: () => void) => () => void
	readonly onSubmit: (command: LauncherV3Command) => Promise<void>
	readonly onRetry: () => void
	readonly onSkip: () => void
	readonly onReset: () => void
	readonly setDependencies: (dependencies: LauncherV3LaunchAdapterDependencies) => void
	readonly attach: () => () => void
}

/** React-owned launch loop with stable recovery identities across every retry. */
export const createLauncherV3LaunchAdapter = (
	initialDependencies: LauncherV3LaunchAdapterDependencies,
): LauncherV3LaunchAdapter => {
	let dependencies = initialDependencies
	let state: AdapterState = IDLE_STATE
	const listeners = new Set<() => void>()
	const session: { attempt: ActiveAttempt | null; unmounted: boolean } = { attempt: null, unmounted: false }

	const setState = (next: AdapterState) => {
		if (Object.is(state, next)) {
			return
		}
		state = next
		for (const listener of listeners) {
			listener()
		}
	}

	const isCurrent = (attempt: ActiveAttempt) => session.attempt === attempt && !attempt.cancelled

	const setCurrentState = (attempt: ActiveAttempt, next: AdapterState) => {
		if (isCurrent(attempt) && !attempt.detachedFromLauncher) {
			setState(next)
		}
	}

	const completeSuccess = async (
		attempt: ActiveAttempt,
		result: LauncherV3LaunchResult,
		dependenciesForAttempt: LauncherV3LaunchAdapterDependencies,
	) => {
		if (!isCurrent(attempt)) {
			return
		}
		const optimistic = { resolve: () => {}, reject: (_error: unknown) => {} }
		const optimisticConfirmation = new Promise<void>((resolve, reject) => {
			optimistic.resolve = resolve
			optimistic.reject = reject
		})
		dependenciesForAttempt.success.applyOptimisticLaunch(attempt.command, result, optimisticConfirmation)
		dependenciesForAttempt.success.rememberLaunch(attempt.command)
		const navigation = attempt.detachedFromLauncher
			? undefined
			: dependenciesForAttempt.success.navigate(result.navigation)
		const confirmation = Promise.all([
			dependenciesForAttempt.tasks.waitForTask(result.taskId, result.transactionId ?? ''),
			dependenciesForAttempt.tasks.waitForSession(result.sessionId, result.transactionId ?? ''),
		]).then(() => undefined)
		void confirmation.then(optimistic.resolve, optimistic.reject)
		await navigation
		return { confirmation }
	}

	const onSubmit = async (command: LauncherV3Command) => {
		if (session.attempt) {
			return
		}
		const launchIdentity = dependencies.draftLifecycle.ensureLaunchIdentity()

		const attempt: ActiveAttempt = {
			command,
			ids: {
				taskId: launchIdentity.draftId,
				firstSessionId: launchIdentity.firstSessionId,
				firstEventId: launchIdentity.firstEventId,
			},
			cancelled: false,
			detachedFromLauncher: session.unmounted,
			lastOperation: null,
			pendingAction: null,
		}
		const dependenciesForAttempt = dependencies
		dependenciesForAttempt.draftLifecycle.markLaunching()
		session.attempt = attempt

		if (dependenciesForAttempt.repositorySourcesMissing && dependenciesForAttempt.onRepositorySourcesRequired) {
			const missing = await dependenciesForAttempt.repositorySourcesMissing(command)
			attempt.detachedFromLauncher ||= session.unmounted
			if (missing && !attempt.detachedFromLauncher) {
				session.attempt = null
				dependenciesForAttempt.draftLifecycle.markIdle()
				dependenciesForAttempt.onRepositorySourcesRequired(command)
				return
			}
		}

		const report = (operation: LauncherV3Operation) => {
			if (!isCurrent(attempt)) {
				return
			}
			attempt.lastOperation = operation
			setCurrentState(attempt, stateForOperation(operation))
		}

		try {
			while (isCurrent(attempt)) {
				dependenciesForAttempt.draftLifecycle.markLaunching()
				let result: LauncherV3LaunchResult
				try {
					result = await launchTask(
						{ command, ids: attempt.ids },
						{ tasks: dependenciesForAttempt.tasks, operations: { report } },
					)
				} catch (error) {
					if (!isCurrent(attempt)) {
						return
					}
					dependenciesForAttempt.draftLifecycle.markIdle()
					if (attempt.detachedFromLauncher) {
						toast.error('Could not launch task', {
							description: 'Your draft is saved on this device. Open the launcher to try again.',
						})
						return
					}
					if (isRepositorySourcesRequiredError(error) && dependenciesForAttempt.onRepositorySourcesRequired) {
						setCurrentState(attempt, IDLE_STATE)
						dependenciesForAttempt.onRepositorySourcesRequired(attempt.command)
						return
					}
					setCurrentState(attempt, definiteFailureState(attempt.lastOperation, error))
					const action = await waitForRecoveryAction(attempt, ['retry', 'reset'])
					attempt.pendingAction = null
					if (!isCurrent(attempt)) {
						return
					}
					if (action === 'reset') {
						setCurrentState(attempt, IDLE_STATE)
						return
					}
					attempt.lastOperation = null
					continue
				}

				const success = await completeSuccess(attempt, result, dependenciesForAttempt)
				if (!success) {
					return
				}
				void success.confirmation
					.then(() => {
						dependenciesForAttempt.draftLifecycle.markCommitted(result.taskId)
						report({
							phase: 'complete',
							taskId: result.taskId,
							sessionId: result.sessionId,
							transactionId: result.transactionId,
						})
					})
					.catch(() => undefined)
				return
			}
		} finally {
			if (session.attempt === attempt) {
				session.attempt = null
			}
		}
	}

	const chooseRecoveryAction = (action: RecoveryAction) => {
		const attempt = session.attempt
		const pending = attempt?.pendingAction
		if (!attempt || !pending?.allowed.has(action)) {
			return
		}
		attempt.pendingAction = null
		pending.resolve(action)
	}

	// A launch request in flight when the launcher unmounts still reaches the server.
	const attach = () => {
		// A second attach after a detach must clear the flag, or every launch would count as detached and the repository-sources dialog could never open.
		session.unmounted = false
		dependencies.draftLifecycle.enableCommitCleanup()
		return () => {
			session.unmounted = true
			const attempt = session.attempt
			if (!attempt) {
				return
			}
			if (attempt.pendingAction) {
				attempt.cancelled = true
				attempt.pendingAction.resolve('reset')
				attempt.pendingAction = null
				session.attempt = null
				return
			}
			attempt.detachedFromLauncher = true
		}
	}

	return {
		read: () => state,
		subscribe: (changed) => {
			listeners.add(changed)
			return () => {
				listeners.delete(changed)
			}
		},
		onSubmit,
		onRetry: () => chooseRecoveryAction('retry'),
		onSkip: () => chooseRecoveryAction('skip'),
		onReset: () => chooseRecoveryAction('reset'),
		setDependencies: (next) => {
			dependencies = next
		},
		attach,
	}
}

// The adapter's progress state as a Stream: now, then after each change.
//   Subscription.make('launch-progress', launcherV3LaunchProgressStream(adapter).pipe(Stream.map(toMessage)))
export const launcherV3LaunchProgressStream = (adapter: LauncherV3LaunchAdapter): Stream.Stream<AdapterState> =>
	storeStream({ subscribe: adapter.subscribe, read: adapter.read })

// The hook's mount effect as a Subscription's stream: attached while the Subscription runs, detached when it stops. It emits nothing.
//   Subscription.make('launch-attached', launcherV3LaunchAdapterAttachedStream(adapter))
export const launcherV3LaunchAdapterAttachedStream = (adapter: LauncherV3LaunchAdapter): Stream.Stream<never> =>
	heldStream({ hold: adapter.attach })
