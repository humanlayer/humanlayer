// What an agent is told about folders that other tasks share with its task.

import type { ISyncManager } from './sync-service-types'
import type { SharedFolder, SharedFolderReport } from './task-folder/shared-folders'

const MAX_LISTED_FILES = 20

/** Where a shared folder's files come from: `screenshots/ in the task "Login page" (<id>)`. */
export function sharedFolderSource({ sourcePath, sourceTaskId, sourceTaskName }: SharedFolder): string {
	const task = sourceTaskName ? `the task "${sourceTaskName}" (${sourceTaskId})` : `the task ${sourceTaskId}`
	return `${sourcePath}/ in ${task}`
}

/** Says what HumanLayer undid in shared folders, and which files only this host has. */
export function sharedFolderNotes(
	{ undone, movedBack, localOnly }: SharedFolderReport,
	syncManager: Pick<ISyncManager, 'sharedFolderOf'>,
): string[] {
	const notes: string[] = []
	const restored = undone.filter((change) => !change.isGone)
	if (restored.length > 0) {
		const lines = restored.map(({ path, trashed }) =>
			trashed ? `${path} (your version is now ${trashed})` : `${path} (it was removed)`,
		)
		notes.push(
			listFiles('Shared folders are read-only here, so HumanLayer put the original files back:', lines) +
				sourcesOf(restored, syncManager),
		)
	}
	const gone = undone.filter((change) => change.isGone)
	if (gone.length > 0) {
		const lines = gone.map(({ path, trashed }) => `${path} (your version is now ${trashed})`)
		notes.push(listFiles('These files are no longer shared with this task:', lines))
	}
	if (movedBack.length > 0) {
		const lines = movedBack.map(({ from, to }) => `${from} is ${to} again`)
		notes.push(
			listFiles('Files of this task cannot go into a shared folder, so HumanLayer moved them back:', lines),
		)
	}
	if (localOnly.length > 0) {
		const paths = localOnly.map(({ path }) => path)
		notes.push(
			`${listFiles('These files are in a shared folder, which is read-only here. So only this host has them, and the user does not see them:', paths)}\nMove them to another folder to save them in this task.${sourcesOf(localOnly, syncManager)}`,
		)
	}
	return notes
}

/**
 * What to tell an agent whose tool just read or changed a file in a shared folder, after undoing a
 * change. Undefined for any other file, which the caller uploads. Never rejects.
 */
export async function handleSharedFile(
	fileName: string,
	tool: 'read' | 'write',
	syncManager: ISyncManager,
): Promise<string | undefined> {
	if (!syncManager.isInSharedFolder(fileName)) return undefined
	const sources = sourcesOf([{ path: fileName }], syncManager)
	if (tool === 'read') return `${fileName} is in a folder that another task shares with this one.${sources}`
	const report = await syncManager.restoreSharedFolders()
	const { undone, localOnly } = report
	const relevant = { ...report, localOnly: localOnly.filter(({ path }) => path === fileName) }
	const notes = sharedFolderNotes(relevant, syncManager)
	const isMentioned = [...undone, ...relevant.localOnly].some(({ path }) => path === fileName)
	if (!isMentioned) {
		notes.unshift(
			`${fileName} is in a shared folder, which is read-only here. HumanLayer does not save changes to it.${sources}`,
		)
	}
	return notes.join('\n\n')
}

function listFiles(title: string, lines: readonly string[]): string {
	const listed = lines.slice(0, MAX_LISTED_FILES).map((line) => `- ${line}`)
	if (lines.length > listed.length) listed.push(`- and ${lines.length - listed.length} more`)
	return `${title}\n${listed.join('\n')}`
}

function sourcesOf(files: readonly { path: string }[], syncManager: Pick<ISyncManager, 'sharedFolderOf'>): string {
	const folders = new Map(files.map(({ path }) => [syncManager.sharedFolderOf(path)?.name, path]))
	const sources = [...folders].flatMap(([name, path]) => {
		const folder = syncManager.sharedFolderOf(path)
		return name && folder ? [`\n${name}/ comes from ${sharedFolderSource(folder)}. Change its files there.`] : []
	})
	return sources.join('')
}
