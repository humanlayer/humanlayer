import { resolveArtifactSubpath } from '@humanlayer/ui/lib/html-artifact-assets'

import { artifactFinder, type FindableArtifact } from '@/lib/find-artifact'
import { parseTaskArtifactPath } from '@/lib/task-artifact-path'

/** A Markdown document of a task. It names the task's other files by path. */
export interface TaskDocument {
	taskId: string
	taskSlug: string | null
	/** Its path in the task. A relative path starts from its folder. */
	fileName: string
	/** The paths it was moved away from, newest last. */
	formerNames?: readonly string[] | null
}

/** Where a path in a document points. */
export type DocumentPath =
	/** Something the browser opens by itself: a web address, an anchor on the page, a data URL. */
	| { kind: 'url' }
	/** An absolute path outside every task's folder: a file on the agent's host that never reaches the cloud. */
	| { kind: 'host' }
	/** A file of a task. The first of `names` that the task has is the one. */
	| { kind: 'task'; taskId?: string; taskSlug?: string; names: string[] }

const URL_SCHEME = /^[a-z][a-z\d+.-]*:/i
/** A `file:` address names a file on a computer, which a page of the app can't open. */
const FILE_URL = /^file:/i

/**
 * Reads a path the way the agent meant it. Agents write paths from the task folder's root
 * (`screenshots/a.png`), as the instructions show them, but a browser and the HTML viewer read a
 * relative path from the document's own folder. Both are tried: the document's folder first, as
 * a browser would, so `a.png` next to `notes/x.md` wins over an `a.png` at the root. Then the
 * folders the document was in before, because a document moved without its images keeps the
 * paths it was written with. The task folder's root comes last.
 *
 * A path into `.humanlayer/tasks/<slug>/` or `.humanlayer/riptide/artifacts/<task ID>/`, absolute or
 * not, names its task's root, whichever task that is.
 */
export function documentPath(path: string, document: TaskDocument): DocumentPath {
	const trimmed = path.trim()
	if (isBrowserAddress(trimmed)) return { kind: 'url' }

	const named = parseTaskArtifactPath(trimmed)
	if (named) {
		const names = [resolveArtifactSubpath('', named.fileName)].filter((name) => name !== null)
		// Drafts can share a slug, so a path to the document's own slug means the document's own task.
		const own = named.taskId === document.taskId || (!!named.taskSlug && named.taskSlug === document.taskSlug)
		if (own) return { kind: 'task', taskId: document.taskId, names }
		return named.taskId
			? { kind: 'task', taskId: named.taskId, names }
			: { kind: 'task', taskSlug: named.taskSlug, names }
	}
	if (trimmed.startsWith('/') || trimmed.startsWith('~') || trimmed.startsWith('\\') || FILE_URL.test(trimmed))
		return { kind: 'host' }

	const folders = [document.fileName].concat((document.formerNames ?? []).slice().reverse())
	const names = [...folders.map((name) => resolveArtifactSubpath(name, trimmed)), resolveArtifactSubpath('', trimmed)]
	return {
		kind: 'task',
		taskId: document.taskId,
		names: [...new Set(names.filter((name) => name !== null))],
	}
}

/**
 * Whether the browser opens `path` by itself: a web address, an anchor on the page, a data URL. Not a
 * `file:` address, which may name a file of a task.
 */
export function isBrowserAddress(path: string): boolean {
	const trimmed = path.trim()
	return (
		!trimmed ||
		trimmed.startsWith('#') ||
		trimmed.startsWith('//') ||
		(URL_SCHEME.test(trimmed) && !FILE_URL.test(trimmed))
	)
}

export interface DocumentFileSources<T extends FindableArtifact> {
	/** The artifacts of the document's task. */
	own: readonly T[]
	/**
	 * The artifacts in folders that other tasks share with the document's task, as it names them, with the
	 * original as `sharedFrom`. Only those of source tasks the reader can open.
	 */
	shared: readonly (T & { sharedFrom?: T })[]
	/** The artifacts of another task that a path names. */
	ofTask: (scope: { taskId?: string; taskSlug?: string }) => readonly T[]
}

/** Why a document shows a note in place of an image, for the note's tooltip. */
export function unshownImageNote(reason: 'host' | 'missing' | 'error' | 'unshared', path: string): string {
	if (reason === 'host') return `${path} is on the host. Only images in the task's artifacts can be shown here.`
	if (reason === 'unshared') return `${path} isn't shared. Only this artifact is.`
	if (reason === 'missing') return `Could not find ${path} in the task's artifacts.`
	return `Could not load ${path}. Reload the page to try again.`
}

/**
 * The artifact a task path stands for, or undefined when no file has that name, now or before it was moved.
 * A file in a shared folder resolves to the source task's artifact, which is the one that has the file.
 */
export function findDocumentFile<T extends FindableArtifact>(
	path: Extract<DocumentPath, { kind: 'task' }>,
	document: TaskDocument,
	sources: DocumentFileSources<T>,
): T | undefined {
	if (path.taskId !== document.taskId) {
		const find = artifactFinder(sources.ofTask(path))
		for (const name of path.names) {
			const found = find(name)[0]
			if (found) return found
		}
		return undefined
	}
	const findOwn = artifactFinder(sources.own)
	const findShared = artifactFinder(sources.shared)
	for (const name of path.names) {
		const found = findOwn(name)[0] ?? findShared(name)[0]?.sharedFrom
		if (found) return found
	}
	return undefined
}

/** What a path in a document stands for. */
export type DocumentFile<T> =
	| { kind: 'url' }
	| { kind: 'host' }
	/**
	 * `artifact` is undefined when the task has no such file, or while its files are still loading. `taskId` is
	 * the task to open it in.
	 */
	| { kind: 'task'; artifact: T | undefined; taskId: string | undefined }

/**
 * The file a path in `document` names, by the rules in {@link documentPath}, and the task to open it in. A
 * file of a folder that another task shares with the document's task opens in the document's task, the way
 * its file tree opens it. `document` is null while it loads.
 */
export function findDocumentPath<T extends FindableArtifact & { task_id?: string | null }>(
	path: string,
	document: TaskDocument | null,
	sources: DocumentFileSources<T>,
): DocumentFile<T> {
	if (!document)
		return isBrowserAddress(path) ? { kind: 'url' } : { kind: 'task', artifact: undefined, taskId: undefined }
	const target = documentPath(path, document)
	if (target.kind !== 'task') return target
	const artifact = findDocumentFile(target, document, sources)
	if (!artifact) return { kind: 'task', artifact, taskId: undefined }
	const taskId = target.taskId === document.taskId ? document.taskId : (artifact.task_id ?? undefined)
	return { kind: 'task', artifact, taskId }
}
