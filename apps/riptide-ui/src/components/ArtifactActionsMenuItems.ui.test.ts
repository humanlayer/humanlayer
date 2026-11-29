import { describe, expect, test } from 'vitest'

import { ArtifactActionsMenuItems, artifactActionsMenuEntries } from './ArtifactActionsMenuItems.ui'

const labels = (entries: ReturnType<typeof artifactActionsMenuEntries>) =>
	entries.map((entry) => (entry._tag === 'Item' ? entry.label : '---'))

describe('artifactActionsMenuEntries', () => {
	test('lists nothing without content, an artifact, a file or a delete', () => {
		expect(artifactActionsMenuEntries({ workingDirectory: null })).toEqual([])
	})

	test('copy contents comes alone when there is nothing else', () => {
		expect(labels(artifactActionsMenuEntries({ workingDirectory: null, content: 'hello' }))).toEqual([
			'Copy Contents',
		])
	})

	test('an artifact adds sharing, after a separator that follows the contents', () => {
		expect(
			labels(artifactActionsMenuEntries({ workingDirectory: null, content: 'hello', artifactId: 'artifact-1' })),
		).toEqual(['Copy Contents', '---', 'Share artifact'])
	})

	test('file actions need a path and a working directory, and follow a separator when sharing is there', () => {
		expect(
			labels(
				artifactActionsMenuEntries({
					workingDirectory: '/repo',
					filePath: 'notes/a.md',
					artifactId: 'artifact-1',
				}),
			),
		).toEqual(['Share artifact', '---', 'Open in Editor', 'Copy Path', 'Copy Relative Path'])
		expect(artifactActionsMenuEntries({ workingDirectory: null, filePath: 'notes/a.md' })).toEqual([])
		expect(artifactActionsMenuEntries({ workingDirectory: '/repo' })).toEqual([])
	})

	test('file actions without an artifact have no separator before them', () => {
		expect(labels(artifactActionsMenuEntries({ workingDirectory: '/repo', filePath: 'notes/a.md' }))).toEqual([
			'Open in Editor',
			'Copy Path',
			'Copy Relative Path',
		])
	})

	test('delete is the last entry, destructive, after a separator', () => {
		const entries = artifactActionsMenuEntries({
			workingDirectory: null,
			artifactId: 'artifact-1',
			showDelete: true,
		})
		expect(labels(entries)).toEqual(['Share artifact', '---', 'Delete Artifact'])
		expect(entries.at(-1)).toMatchObject({ _tag: 'Item', value: 'delete', destructive: true })
	})
})

describe('ArtifactActionsMenuItems', () => {
	test('keys items by value and separators by position', () => {
		const entries = artifactActionsMenuEntries({
			workingDirectory: null,
			content: 'hello',
			artifactId: 'artifact-1',
		})
		const drawn = ArtifactActionsMenuItems(entries, {
			item: (entry, key) => `item:${key}:${entry.label}`,
			separator: (key) => `separator:${key}`,
		})
		expect(drawn).toEqual([
			'item:copy-contents:Copy Contents',
			'separator:separator-1',
			'item:share:Share artifact',
		])
	})
})
