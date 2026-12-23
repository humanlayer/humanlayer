import { isAtArtifactPath } from '@humanlayer/riptide-api-contract/lib/filename-validation'

import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'

/**
 * Where a folder of another task shows up in this one. A file there is in the cloud only as an artifact
 * of the source task.
 */
export type SharedFolderPath = {
	/** What the folder is called in this task. */
	name: string
	/** The folder in the source task, without a slash at the end. */
	sourcePath: string
}

/**
 * The artifacts of a source task that are in a shared folder, as this task names them. Each keeps its ID
 * and has the original as `sharedFrom`. Names a file had earlier in the folder are kept, so old links work here too.
 */
export function artifactsInSharedFolder(
	{ name, sourcePath }: SharedFolderPath,
	sourceArtifacts: readonly TaskArtifact[],
): TaskArtifact[] {
	const inFolder = (path: string) => isAtArtifactPath(path, `${sourcePath}/`)
	const pathHere = (path: string) => `${name}${path.slice(sourcePath.length)}`
	return sourceArtifacts
		.filter((artifact) => inFolder(artifact.file_name))
		.map((artifact) => ({
			...artifact,
			file_name: pathHere(artifact.file_name),
			former_names: (artifact.former_names ?? []).filter(inFolder).map(pathHere),
			sharedFrom: artifact,
		}))
}
