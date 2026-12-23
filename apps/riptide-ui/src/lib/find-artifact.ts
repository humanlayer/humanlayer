import { resolveArtifactSubpath } from '@humanlayer/ui/lib/html-artifact-assets'

/** What a lookup of an artifact by its path needs to know. */
export interface FindableArtifact {
	file_name: string
	/** The paths it was moved away from, newest last. */
	former_names?: readonly string[] | null
	created_at?: bigint | null
}

/**
 * macOS puts U+202F (narrow no-break space) in screenshot names, and can spell an accented letter as two
 * characters, where the path in a message has a plain space or one character.
 */
function comparable(path: string): string {
	return path.replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ').normalize('NFC')
}

/**
 * Looks up the artifacts a path stands for: the ones that have that name now, or else the ones that were
 * moved away from it, so a link in an old message still opens the file. The one created last comes first,
 * as on the server. Leave out deleted artifacts.
 */
export function artifactFinder<T extends FindableArtifact>(artifacts: readonly T[]): (path: string) => T[] {
	const byName = new Map<string, T[]>()
	const byFormerName = new Map<string, T[]>()
	for (const artifact of [...artifacts].sort(newestFirst)) {
		add(byName, artifact.file_name, artifact)
		for (const name of new Set(artifact.former_names)) add(byFormerName, name, artifact)
	}
	return (path) => {
		const name = comparable(path)
		return byName.get(name) ?? byFormerName.get(name) ?? []
	}
}

/**
 * The file a relative link in an HTML artifact points to. A page keeps the links it was written with, so
 * if it was moved without its images, they are found from the folder it was in before.
 */
export function findHtmlAsset<T extends FindableArtifact>(
	artifacts: readonly T[],
	page: FindableArtifact,
	reference: string,
): T | undefined {
	const find = artifactFinder(artifacts)
	const pageNames = (page.former_names ?? []).concat(page.file_name).reverse()
	for (const pageName of pageNames) {
		const path = resolveArtifactSubpath(pageName, reference)
		const asset = path ? find(path)[0] : undefined
		if (asset) return asset
	}
	return undefined
}

function add<T>(index: Map<string, T[]>, name: string, artifact: T): void {
	const key = comparable(name)
	const named = index.get(key)
	if (named) named.push(artifact)
	else index.set(key, [artifact])
}

function newestFirst(a: FindableArtifact, b: FindableArtifact): number {
	const createdA = a.created_at ?? 0n
	const createdB = b.created_at ?? 0n
	if (createdA === createdB) return 0
	return createdA > createdB ? -1 : 1
}
