import type { ISyncService } from './sync-service-types'

/** A sync service that others can hold before the real one exists, which needs some of them itself. */
export function createLateSyncService(): ISyncService & { start(target: ISyncService): void } {
	let target: ISyncService | undefined
	return {
		start: (syncService) => {
			target = syncService
		},
		ensureTaskSync: async (...args) => {
			if (target === undefined) throw new Error('Sync service is not ready')
			return target.ensureTaskSync(...args)
		},
		shutdown: async () => target?.shutdown(),
		getDebugState: () =>
			target?.getDebugState() ?? { activeTaskIds: [], registeredTaskIds: [], pendingTaskIds: [] },
	}
}
