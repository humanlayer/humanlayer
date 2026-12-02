import { heldStream, storeStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'
import { toast } from 'sonner'

import { isRepositorySourcesRequiredError } from '@/lib/repository-sources'
import { getTaskCreationError } from '@/lib/task-creation-error'
import type { LauncherV3Command } from '@/modules/launcher-v3/launcher-v3-form'
import {
	launchTask,
	type LauncherV3LaunchDependencies,
	type LauncherV3LaunchResult,
	type LauncherV3NavigationTarget,
	type LauncherV3Operation,
} from '@/modules/launcher-v3/launcher-v3-launch'

import type { LauncherV3DraftLifecycle } from './drafts/useLauncherV3DraftController.ui'
import type {
	LauncherProgressOperation,
	LauncherProgressOperationStatus,
	LauncherProgressRecovery,
} from './progress/LauncherProgress.shared'

type LaunchExecutionDependencies = Omit<LauncherV3LaunchDependencies, 'operations'>

export interface LauncherV3LaunchAdapterDependencies extends LaunchExecutionDependencies {
	draftLifecycle: LauncherV3DraftLifecycle
	/** Resolves true when the project's repository sources still need setup. */
	repositorySourcesMissing?: (command: LauncherV3Command) => Promise<boolean>
	onRepositorySourcesRequired?: (command: LauncherV3Command) => void
	success: {
		applyOptimisticLaunch(
			command: LauncherV3Command,
			result: LauncherV3LaunchResult,
			confirmation: Promise<void>,
		): void
		rememberLaunch(command: LauncherV3Command): void
		navigate(target: LauncherV3NavigationTarget): void | Promise<void>
	}
}

export interface AdapterState {
	steps: readonly LauncherProgressOperation[]
	recovery: LauncherProgressRecovery | null
}

export type RecoveryAction = 'retry' | 'skip' | 'reset'

interface PendingRecoveryAction {
	allowed: ReadonlySet<RecoveryAction>
	resolve(action: RecoveryAction): void
}

export interface ActiveAttempt {
	command: LauncherV3Command
	ids: {
		taskId: string
		firstSessionId: string
		firstEventId: string
	}
	cancelled: boolean
	detachedFromLauncher: boolean
	lastOperation: LauncherV3Operation | null
	pendingAction: PendingRecoveryAction | null
}

const STEP_DEFINITIONS = [
	{ id: 'building-request', name: 'Prepare launch' },
	{ id: 'creating-task', name: 'Create task' },
	{ id: 'confirming-sync', name: 'Confirm task and session sync' },
] as const

export const IDLE_STATE: AdapterState = { steps: [], recovery: null }

function stepsWithStatuses(
	buildingRequest: LauncherProgressOperationStatus,
	creatingTask: LauncherProgressOperationStatus,
	confirmingSync: LauncherProgressOperationStatus,
): readonly LauncherProgressOperation[] {
	const [buildingStep, creatingStep, confirmingStep] = STEP_DEFINITIONS
	return [
		{ ...buildingStep, status: buildingRequest },
		{ ...creatingStep, status: creatingTask },
		{ ...confirmingStep, status: confirmingSync },
	]
}

export function stateForOperation(operation: LauncherV3Operation): AdapterState {
	switch (operation.phase) {
		case 'building-request':
			return { steps: stepsWithStatuses('running', 'pending', 'pending'), recovery: null }
		case 'creating-task':
			return { steps: stepsWithStatuses('success', 'running', 'pending'), recovery: null }
		case 'confirming-sync':
			return { steps: stepsWithStatuses('success', 'success', 'running'), recovery: null }
		case 'complete':
			return { steps: stepsWithStatuses('success', 'success', 'success'), recovery: null }
	}
}

export function definiteFailureState(operation: LauncherV3Operation | null, error: unknown): AdapterState {
	const failureIndex = operation?.phase === 'creating-task' ? 1 : operation?.phase === 'confirming-sync' ? 2 : 0
	const statuses: [
		LauncherProgressOperationStatus,
		LauncherProgressOperationStatus,
		LauncherProgressOperationStatus,
	] = ['pending', 'pending', 'pending']
	for (let index = 0; index < failureIndex; index += 1) statuses[index] = 'success'
	statuses[failureIndex] = 'error'
	return {
		steps: stepsWithStatuses(statuses[0], statuses[1], statuses[2]),
		recovery: {
			kind: 'definite-failure',
			message: getTaskCreationError(error, 'Task creation failed.').errorMessage,
		},
	}
}

export function waitForRecoveryAction(
	attempt: ActiveAttempt,
	allowed: readonly RecoveryAction[],
): Promise<RecoveryAction> {
	return new Promise((resolve) => {
		attempt.pendingAction = { allowed: new Set(allowed), resolve }
	})
}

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
