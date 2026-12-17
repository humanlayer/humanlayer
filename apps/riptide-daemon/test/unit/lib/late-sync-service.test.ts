import { expect, test, vi } from 'vitest'

import { createLateSyncService } from '../../../src/lib/late-sync-service'
import { createEmptyTaskSync } from '../../helpers/recording-sync-manager'

test('passes everything on to the real sync service once there is one', async () => {
	const syncService = createLateSyncService()
	await expect(syncService.ensureTaskSync('task-1', '/repo', { isNewSession: true })).rejects.toThrow('not ready')

	const taskSync = createEmptyTaskSync()
	const ensureTaskSync = vi.fn(async () => taskSync)
	const debugState = { activeTaskIds: ['task-1'], registeredTaskIds: [], pendingTaskIds: [] }
	syncService.start({ ensureTaskSync, shutdown: () => {}, getDebugState: () => debugState })

	expect(await syncService.ensureTaskSync('task-1', '/repo', { isNewSession: true })).toBe(taskSync)
	// Without isNewSession, a task whose setup failed once isn't tried again.
	expect(ensureTaskSync).toHaveBeenCalledWith('task-1', '/repo', { isNewSession: true })
	expect(syncService.getDebugState()).toBe(debugState)
})
