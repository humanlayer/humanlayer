export type LauncherProgressOperationStatus = 'pending' | 'running' | 'success' | 'error' | 'skipped'

export interface LauncherProgressOperation {
	id: string
	name: string
	status: LauncherProgressOperationStatus
}

export type LauncherProgressRecovery =
	| { kind: 'uncertain-persistence'; message: string }
	| { kind: 'definite-failure'; message: string }

/**
 * State-and-actions seam supplied by the future launch adapter. Keeping recovery
 * discriminated prevents definite failures from inheriting the uncertain
 * persistence loop's Skip action.
 */
export interface LauncherV3Operations {
	steps: readonly LauncherProgressOperation[]
	recovery: LauncherProgressRecovery | null
	onRetry: () => void
	onSkip: () => void
	onReset: () => void
}

export const statusLabels: Record<LauncherProgressOperationStatus, string> = {
	pending: 'Pending',
	running: 'In progress',
	success: 'Complete',
	error: 'Failed',
	skipped: 'Skipped',
}
