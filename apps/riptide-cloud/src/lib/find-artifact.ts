interface FindableArtifact {
	file_name: string
	/** The paths it was moved away from, newest last. */
	former_names: readonly string[] | null
	created_at: bigint
}

/** macOS puts U+202F (narrow no-break space) in screenshot names, where the path in a document has a space. */
function normalizeWhitespace(path: string): string {
	return path.replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
}

/**
 * The artifact a path stands for: the one that has that name now, or else the one created last of those
 * that were moved away from it. Leave out deleted artifacts.
 */
export function findArtifact<T extends FindableArtifact>(artifacts: readonly T[], path: string): T | undefined {
	const wanted = normalizeWhitespace(path)
	const isWanted = (name: string) => normalizeWhitespace(name) === wanted
	const newestFirst = [...artifacts].sort((a, b) => Number(b.created_at - a.created_at))
	return (
		newestFirst.find((artifact) => isWanted(artifact.file_name)) ??
		newestFirst.find((artifact) => artifact.former_names?.some(isWanted))
	)
}
