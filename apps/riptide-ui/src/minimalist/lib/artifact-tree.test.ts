import { describe, expect, it } from 'vitest'

import type { SharedFolder } from '@/hooks/live-queries/useSharedFolders'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { type ArtifactFolder, artifactTree, viewerFor } from '@/minimalist/lib/artifact-tree'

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
	it('lists documents newest first, with the task prompt last however new it is', () => {
		const { documents } = artifactTree(artifacts('01-research.md', '02-design.md', 'task.md'))
		expect(names(documents)).toEqual(['02-design.md', '01-research.md', 'task.md'])
	})

	it('orders folders A to Z with uploads last, whatever changed most recently', () => {
		const { folders } = artifactTree(
			artifacts(
				'uploads/a.png',
				'screenshots/a.png',
				'phase-10/a.md',
				'phase-9/a.md',
				'zebra/a.md',
				'mocks/a.html',
			),
		)
		expect(labels(folders)).toEqual(['mocks', 'phase-9', 'phase-10', 'screenshots', 'zebra', 'uploads'])
	})

	it('nests folders, counts everything inside and lists files newest first', () => {
		const { folders } = artifactTree(artifacts('evidence/a.md', 'evidence/run/b.md', 'evidence/c.md'))
		expect(folders).toHaveLength(1)
		expect(folders[0]).toMatchObject({ path: 'evidence', fileCount: 3 })
		expect(names(folders[0]!.artifacts)).toEqual(['evidence/c.md', 'evidence/a.md'])
		expect(folders[0]!.folders[0]).toMatchObject({ path: 'evidence/run', label: 'run', fileCount: 1 })
	})

	it('gives a folder that holds only one folder a shared row', () => {
		const { folders } = artifactTree(artifacts('experiments/query-cost/runs/1.json', 'experiments/query-cost/a.md'))
		expect(folders[0]).toMatchObject({
			path: 'experiments/query-cost',
			label: 'experiments/query-cost',
			fileCount: 2,
		})
		expect(folders[0]!.folders[0]).toMatchObject({ path: 'experiments/query-cost/runs', label: 'runs' })
	})

	it('keeps uploads last when its row is shared', () => {
		const { folders } = artifactTree(artifacts('uploads/old/a.png', 'zebra/a.md'))
		expect(labels(folders)).toEqual(['zebra', 'uploads/old'])
	})

	it('hides tmp at the top level only', () => {
		const { documents, folders } = artifactTree(
			artifacts('tmp/a.md', 'tmp/deep/b.md', 'evidence/tmp/c.md', 'tmp.md'),
		)
		expect(names(documents)).toEqual(['tmp.md'])
		expect(labels(folders)).toEqual(['evidence/tmp'])
	})

	it('treats a task.md inside a folder as any other file', () => {
		const { folders } = artifactTree(artifacts('evidence/a.md', 'evidence/task.md'))
		expect(names(folders[0]!.artifacts)).toEqual(['evidence/task.md', 'evidence/a.md'])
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

describe('viewerFor', () => {
	const viewer = (file_name: string, storage_type = 's3') => viewerFor({ file_name, storage_type })

	it('shows images and web pages from any folder', () => {
		expect(viewer('board.png')).toBe('image')
		expect(viewer('uploads/01a1-shot.PNG')).toBe('image')
		expect(viewer('demo.html')).toBe('web page')
		expect(viewer('mocks/board.HTM')).toBe('web page')
	})

	it('reads what is stored as text and offers the rest to download', () => {
		expect(viewer('02-research.md', 'postgres')).toBe('document')
		expect(viewer('uploads/notes.txt', 'postgres')).toBe('document')
		expect(viewer('uploads/report.pdf')).toBe('download')
		expect(viewer('bundle.zip')).toBe('download')
		// An uploaded .json is stored as a file; one the agent wrote is stored as text.
		expect(viewer('uploads/data.json')).toBe('download')
		expect(viewer('experiments/run-1.json', 'postgres')).toBe('document')
	})
})
