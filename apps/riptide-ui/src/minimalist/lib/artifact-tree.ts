import { isHtmlFile } from '@humanlayer/ui/lib/file-types'

import type { SharedFolder } from '@/hooks/live-queries/useSharedFolders'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { isImageFileName } from '@/lib/task-artifact-path'
import { isListedArtifact, isPromptArtifact, isTemporaryArtifact } from '@/minimalist/lib/artifacts'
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
		documents: promptLast(root.artifacts),
		folders: foldersIn(root, ''),
	}
}

/** The task's artifacts in one list, for when artifact folders are off. */
export function flatArtifacts(artifacts: TaskArtifact[]): TaskArtifact[] {
	return promptLast(artifacts.filter(isListedArtifact))
}

function promptLast(artifacts: TaskArtifact[]): TaskArtifact[] {
	return [...artifacts.filter((artifact) => !isPromptArtifact(artifact)), ...artifacts.filter(isPromptArtifact)]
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

/** How an artifact opens: by its extension for images and web pages, else by whether it is stored as text. */
export function viewerFor(
	artifact: Pick<TaskArtifact, 'file_name' | 'storage_type'>,
): 'document' | 'web page' | 'image' | 'download' {
	if (isImageFileName(artifact.file_name)) return 'image'
	if (isHtmlFile(artifact.file_name)) return 'web page'
	return artifact.storage_type === 's3' ? 'download' : 'document'
}
