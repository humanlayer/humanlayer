import { mkdir, symlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { getArtifactSymlinkPath } from '@/lib/artifact-paths'
import type { SyncServiceOptions } from '@/lib/sync-service'

/** SyncService options that keep task folders and their records in `testDir`, linked as in a real session. */
export function isolatedTaskFolders(testDir: string) {
	const storagePathOf = (taskId: string) => join(testDir, 'artifacts', taskId)
	return {
		taskFolderPaths: (taskId) => ({
			storagePath: storagePathOf(taskId),
			recordPath: join(testDir, 'artifact-records', `${taskId}.json`),
		}),
		setupArtifactPaths: async (cwd, taskId, taskSlug) => {
			const storagePath = storagePathOf(taskId)
			const symlinkPath = getArtifactSymlinkPath(cwd, taskSlug)
			await mkdir(storagePath, { recursive: true })
			await mkdir(dirname(symlinkPath), { recursive: true })
			await symlink(storagePath, symlinkPath)
			return { storagePath, symlinkPath }
		},
	} satisfies SyncServiceOptions
}
