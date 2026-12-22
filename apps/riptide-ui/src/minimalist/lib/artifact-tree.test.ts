import { describe, expect, it } from 'vitest'

import type { SharedFolder } from '@/hooks/live-queries/useSharedFolders'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { type ArtifactFolder, artifactTree } from '@/minimalist/lib/artifact-tree'

/** Artifacts in the order given, oldest first. */
const artifacts = (...names: string[]) =>
	names.map((file_name, index) => ({
		id: file_name,
		file_name,
		last_updated_at: BigInt(index + 1),
	})) as unknown as TaskArtifact[]

const names = (list: TaskArtifact[]) => list.map((artifact) => artifact.file_name)
const labels = (folders: ArtifactFolder[]) => folders.map((folder) => folder.label)

describe('artifactTree', () => {
	it('nests folders, counts everything inside and lists files newest first', () => {
		const { folders } = artifactTree(artifacts('evidence/a.md', 'evidence/run/b.md', 'evidence/c.md'))
		expect(folders).toHaveLength(1)
		expect(folders[0]).toMatchObject({ path: 'evidence', fileCount: 3 })
		expect(names(folders[0]!.artifacts)).toEqual(['evidence/c.md', 'evidence/a.md'])
		expect(folders[0]!.folders[0]).toMatchObject({ path: 'evidence/run', label: 'run', fileCount: 1 })
	})

	it('gives every shared folder a row of its own among the others, even if it is empty or called tmp', () => {
		const shared = (name: string, ...files: string[]) => ({ name, artifacts: artifacts(...files) }) as SharedFolder
		const { folders } = artifactTree(artifacts('zebra/a.md', 'evidence/a.md'), [
			shared('tmp', 'tmp/deep/b.md'),
			shared('design-tokens'),
		])
		expect(labels(folders)).toEqual(['design-tokens', 'evidence', 'tmp', 'zebra'])
		expect(folders.map((folder) => folder.shared?.name)).toEqual(['design-tokens', undefined, 'tmp', undefined])
		expect(folders[2]?.folders[0]).toMatchObject({ path: 'tmp/deep', label: 'deep', shared: { name: 'tmp' } })
	})
})
