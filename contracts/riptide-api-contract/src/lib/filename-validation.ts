import z from 'zod/v4'

function getDecodedCandidates(val: string): string[] {
	const candidates = [val]

	try {
		const decoded = decodeURIComponent(val)
		if (decoded !== val) {
			candidates.push(decoded)
		}
	} catch {
		// Invalid encoding is fine to pass through.
	}

	return candidates
}

/**
 * Check for dangerous characters in both raw and URL-decoded forms.
 * Returns true if the value contains traversal patterns.
 */
function containsTraversalPatterns(val: string): boolean {
	return getDecodedCandidates(val).some(
		(candidate) =>
			candidate.includes('/') || candidate.includes('\\') || candidate.includes('..') || candidate.includes('\0'),
	)
}

function containsDangerousSubpathPatterns(val: string): boolean {
	if (val.includes('\\') || val.includes('..') || val.includes('\0')) {
		return true
	}

	try {
		const decoded = decodeURIComponent(val)
		if (decoded !== val) {
			return (
				decoded.includes('\\') ||
				decoded.includes('..') ||
				decoded.includes('\0') ||
				decoded.split('/').length !== val.split('/').length
			)
		}
	} catch {
		// Invalid encoding is fine to pass through.
	}

	return false
}

function hasInvalidSubpathStructure(val: string): boolean {
	const hasInvalidSegments = (candidate: string) => {
		if (candidate.startsWith('/') || candidate.endsWith('/')) {
			return true
		}

		return candidate.split('/').some((segment) => segment.length === 0 || segment === '.')
	}

	if (hasInvalidSegments(val)) {
		return true
	}

	try {
		const decoded = decodeURIComponent(val)
		if (decoded !== val) {
			return hasInvalidSegments(decoded)
		}
	} catch {
		// Invalid encoding is fine to pass through.
	}

	return false
}

/**
 * Safe filename schema that rejects path traversal attempts.
 * Use this for flat artifact fileName inputs.
 */
export const safeFileNameSchema = z
	.string()
	.min(1)
	.max(255)
	.refine((val) => !containsTraversalPatterns(val), {
		message: 'Filename cannot contain path separators, traversal sequences, or null bytes',
	})

/**
 * Safe subpath schema that allows nested paths while rejecting traversal attempts.
 * Use this for artifact fileName inputs that should preserve subdirectories.
 */
export const safeSubpathSchema = z
	.string()
	.min(1)
	.max(1024)
	.refine((val) => !containsDangerousSubpathPatterns(val), {
		message: 'Path contains traversal patterns',
	})
	.refine((val) => !hasInvalidSubpathStructure(val), {
		message: 'Path must be relative without empty segments or trailing slashes',
	})

/** Hosts keep these at the top of a task folder for themselves, as `isSyncableSubpath` in session-sdk-artifacts says. */
const HOST_TRASH_FOLDER = '.trash'
const HOST_SHARED_FOLDERS_FILE = '.humanlayer-shared-folders.json'

/**
 * Whether hosts never write a file at this path, so content saved there would reach none of them. Any
 * spelling counts that a disk could keep as the same path.
 */
export function isHostReservedPath(path: string): boolean {
	const folded = foldName(path)
	return folded === HOST_SHARED_FOLDERS_FILE || folded.split('/', 1)[0] === HOST_TRASH_FOLDER
}

/** A path that content can be saved or moved to. Reading and deleting take any {@link safeSubpathSchema}. */
export const writableSubpathSchema = safeSubpathSchema.refine((path) => !isHostReservedPath(path), {
	message: `HumanLayer uses ${HOST_TRASH_FOLDER}/ and ${HOST_SHARED_FOLDERS_FILE} for itself. Choose another path`,
})

/** Where to look in a task's artifacts: one file, or everything in a folder when the path ends in `/`. */
export const artifactPathSchema = z
	.string()
	.refine((path) => safeSubpathSchema.safeParse(path.endsWith('/') ? path.slice(0, -1) : path).success, {
		message: 'Path must be a file such as notes.md, or a folder such as screenshots/',
	})

/** Whether an artifact is at a path that {@link artifactPathSchema} accepts. */
export function isAtArtifactPath(fileName: string, path: string): boolean {
	return path.endsWith('/') ? fileName.startsWith(path) : fileName === path
}

/** Names that some file systems keep as one file: `Café.md` and `café.md`, in either Unicode form. */
export const foldName = (path: string) => path.normalize('NFC').toLowerCase()

/** The app saves attachments here, so the name has to stay free in every task. */
const ATTACHMENTS_FOLDER = 'uploads'

/** What a folder from another task can be called: one folder at the top of the task, and not a hidden one. */
export const sharedFolderNameSchema = safeFileNameSchema
	.max(100)
	.refine((name) => name === name.trim() && !/[.\s]$/.test(name), {
		message: 'A folder name cannot start or end with a space, or end with a period',
	})
	.refine((name) => !name.startsWith('.') && foldName(name) !== ATTACHMENTS_FOLDER, {
		message: 'HumanLayer uses that folder name. Choose another one',
	})

/**
 * Whether a path is a shared folder or something in it. Any spelling counts that one of the task's
 * hosts could keep as the same folder.
 */
export function isInSharedFolder(path: string, folderName: string): boolean {
	return foldName(path.split('/', 1)[0] ?? '') === foldName(folderName)
}
