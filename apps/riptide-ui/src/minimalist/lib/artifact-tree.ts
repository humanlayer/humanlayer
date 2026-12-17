import { isHtmlFile } from '@humanlayer/ui/lib/file-types'

import type { SharedFolder } from '@/hooks/live-queries/useSharedFolders'
import type { DeletedTaskArtifact, TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { isImageFileName } from '@/lib/task-artifact-path'
import { artifactName, isPromptArtifact, isTemporaryArtifact } from '@/minimalist/lib/artifacts'
import { toMs } from '@/minimalist/lib/format'

export type ArtifactFolder = {
	/** Where it is in the task, such as `experiments/query-cost`. */
	path: string
	/** What its row says: its name, or several names when a folder holds only one folder. */
	label: string
	/** Includes files in nested folders. */
	fileCount: number
	folders: ArtifactFolder[]
	artifacts: TaskArtifact[]
	/** The share it belongs to, when another task shares it or a folder around it. */
	shared?: SharedFolder
}

type Directory = { folders: Map<string, Directory>; artifacts: TaskArtifact[]; shared?: SharedFolder }

/**
 * What the sidebar shows for a task's artifacts. Folders are only what the file names imply, so an
 * empty one can't appear. Files are newest first with the task's prompt last; folders are A to Z
 * with `uploads/` last. Temporary files are left out. A folder that another task shares is always there,
 * on a row of its own, even when there is nothing to show in it.
 */
export function artifactTree(
	artifacts: TaskArtifact[],
	sharedFolders: SharedFolder[] = [],
): { documents: TaskArtifact[]; folders: ArtifactFolder[] } {
	const root: Directory = { folders: new Map(), artifacts: [] }
	for (const shared of sharedFolders) root.folders.set(shared.name, { folders: new Map(), artifacts: [], shared })
	const newestFirst = [
		...artifacts.filter((artifact) => !isTemporaryArtifact(artifact)),
		...sharedFolders.flatMap((shared) => shared.artifacts),
	].sort((a, b) => toMs(b.last_updated_at) - toMs(a.last_updated_at))
	for (const artifact of newestFirst) {
		let directory = root
		for (const name of artifact.file_name.split('/').slice(0, -1)) {
			const next = directory.folders.get(name) ?? {
				folders: new Map(),
				artifacts: [],
				shared: directory.shared,
			}
			directory.folders.set(name, next)
			directory = next
		}
		directory.artifacts.push(artifact)
	}
	return {
		documents: [
			...root.artifacts.filter((artifact) => !isPromptArtifact(artifact)),
			...root.artifacts.filter(isPromptArtifact),
		],
		folders: foldersIn(root, ''),
	}
}

function foldersIn(directory: Directory, parent: string): ArtifactFolder[] {
	const isUploads = (name: string) => Number(parent === '' && name === 'uploads')
	return [...directory.folders]
		.sort(([a], [b]) => isUploads(a) - isUploads(b) || a.localeCompare(b, undefined, { numeric: true }))
		.map(([name, child]) => folderRow(child, parent, name))
}

function folderRow(directory: Directory, parent: string, label: string): ArtifactFolder {
	const [only, second] = directory.folders
	const isShare = parent === '' && label === directory.shared?.name
	if (only && !second && directory.artifacts.length === 0 && !isShare)
		return folderRow(only[1], parent, `${label}/${only[0]}`)
	const path = `${parent}${label}`
	const folders = foldersIn(directory, `${path}/`)
	return {
		path,
		label,
		fileCount: folders.reduce((count, folder) => count + folder.fileCount, directory.artifacts.length),
		folders,
		artifacts: directory.artifacts,
		shared: directory.shared,
	}
}

/** Everything one delete removed that is still deleted. */
export type TrashEntry = {
	/** Stays the same while the entry is in the trash. */
	key: string
	/** The folder that holds all of it, else the first artifact's name. */
	name: string
	/** The folder's path, or null when the entry is one artifact or has no folder in common. */
	folder: string | null
	artifacts: DeletedTaskArtifact[]
	/** What restores it as a whole, or null if it was deleted before deletes were batches. */
	batchId: string | null
}

/**
 * What the Trash row shows, one entry for each delete, in the order given. Temporary files are left
 * out, as they are from the tree. So is a delete the server hasn't confirmed, since nothing can restore it yet.
 */
export function trashEntries(deleted: DeletedTaskArtifact[]): TrashEntry[] {
	const deletes = new Map<string, DeletedTaskArtifact[]>()
	for (const artifact of deleted) {
		const isUnconfirmed = artifact.deleted_at !== null && artifact.trash_batch_id === null
		if (isUnconfirmed || isTemporaryArtifact(artifact)) continue
		const key = artifact.trash_batch_id ?? artifact.id
		const together = deletes.get(key) ?? []
		deletes.set(key, together)
		together.push(artifact)
	}
	return [...deletes].flatMap(([key, artifacts]) => {
		const [first, ...others] = artifacts
		if (!first) return []
		const folder = others.length > 0 ? folderOfAll(artifacts) : null
		const firstName = artifactName(first.file_name)
		const name = folder ?? (others.length > 0 ? `${firstName} and ${others.length} more` : firstName)
		return [{ key, name, folder, artifacts, batchId: first.trash_batch_id }]
	})
}

/** The deepest folder that holds every one of the artifacts, or null when that is the top level. */
function folderOfAll(artifacts: TaskArtifact[]): string | null {
	const [first = [], ...others] = artifacts.map((artifact) => artifact.file_name.split('/').slice(0, -1))
	const split = first.findIndex((name, depth) => others.some((folders) => folders[depth] !== name))
	return first.slice(0, split === -1 ? undefined : split).join('/') || null
}

/** How an artifact opens: by its extension for images and web pages, else by whether it is stored as text. */
export function viewerFor(
	artifact: Pick<TaskArtifact, 'file_name' | 'storage_type'>,
): 'document' | 'web page' | 'image' | 'download' {
	if (isImageFileName(artifact.file_name)) return 'image'
	if (isHtmlFile(artifact.file_name)) return 'web page'
	return artifact.storage_type === 's3' ? 'download' : 'document'
}
