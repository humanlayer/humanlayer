import { join } from 'node:path'

import { describe, expect, test } from 'vitest'

import { getArtifactStoragePath } from '../../../src/lib/artifact-paths'
import {
	doesPatchTouchTaskFiles,
	folderNotes,
	getMovesFromApplyPatch,
	getOperationType,
	getTaskArtifactPathsFromApplyPatch,
	isApplyPatchTool,
	isEditTool,
	isReadTool,
	isTextFile,
	isWriteTool,
	trashedNotes,
} from '../../../src/lib/artifact-sync-utils'

describe('doesPatchTouchTaskFiles', () => {
	const inTask = '.humanlayer/tasks/core-1025-task'
	test.each([
		['deletes a task file', `*** Delete File: ${inTask}/plan.md`, true],
		['moves a task file away', `*** Update File: ${inTask}/plan.md\n*** Move to: docs/plan.md`, true],
		['moves a file into the task', `*** Update File: docs/plan.md\n*** Move to: ${inTask}/plan.md`, true],
		['changes other files', '*** Update File: src/index.ts\n*** Move to: src/main.ts', false],
	])('a patch that %s', (_, patch, touches) => {
		const input = { patch_text: `*** Begin Patch\n${patch}\n*** End Patch` }
		expect(doesPatchTouchTaskFiles(input, '/repo', 'task', 'core-1025-task')).toBe(touches)
	})
})

test('getMovesFromApplyPatch pairs each new path with its old one', () => {
	const patch = [
		'*** Update File: a.md',
		'*** Move to: docs/a.md',
		'@@',
		'*** Update File: b.md',
		'@@',
		'*** Update File: c.md',
		'*** Move to: /elsewhere/c.md',
	]
	expect(getMovesFromApplyPatch({ patchText: patch.join('\n') }, '/repo')).toEqual([
		{ from: '/repo/a.md', to: '/repo/docs/a.md' },
		{ from: '/repo/c.md', to: '/elsewhere/c.md' },
	])
})

describe('trashedNotes', () => {
	test('says which deleted files were kept because the cloud did not have their changes', () => {
		const notes = trashedNotes([
			{ path: 'gone.md', trashed: '.trash/gone.md', isDeleted: true },
			{ path: 'kept.md', isDeleted: true },
		])
		expect(notes).toHaveLength(2)
		expect(notes[0]).toContain('- gone.md (your version is now .trash/gone.md)')
		expect(notes[1]).toContain('- kept.md')
		expect(notes[1]).toContain('Delete one if it should go.')
	})
})

describe('folderNotes', () => {
	const names = Array.from({ length: 25 }, (_, index) => `shot-${index}.png`)

	test('says nothing when nothing moved, went away or failed', () => {
		expect(folderNotes({ changes: { moved: [], deleted: [] }, failed: [], sharedNotes: [] })).toEqual([])
	})

	test('names what moved and what was deleted, up to a limit', () => {
		const moved = [{ artifactId: 'a', from: 'plan.md', to: 'docs/plan.md', isNewVersion: false }]
		const [movedNote, deletedNote] = folderNotes({
			changes: { moved, deleted: names },
			failed: [],
			sharedNotes: [],
		})
		expect(movedNote).toContain('- plan.md is now docs/plan.md')
		// An agent read "links" as the links in its documents, and doubted the note. Those it updates itself.
		expect(movedNote).not.toContain('links')
		expect(deletedNote).toContain('- shot-19.png\n- and 5 more')
		// The note says only what the agent can do itself.
		expect(deletedNote).toContain('write it again at the same path')
		expect(deletedNote).not.toContain('trash')
	})

	test('does not promise that comments moved to a name that was taken', () => {
		const moved = [{ artifactId: 'a', from: 'draft.md', to: 'plan.md', isNewVersion: true }]
		const notes = folderNotes({ changes: { moved, deleted: [] }, failed: [], sharedNotes: [] })
		expect(notes).toHaveLength(1)
		expect(notes[0]).toContain('- draft.md is the new version of plan.md')
		expect(notes[0]).toContain('did not come along')
		expect(notes[0]).not.toContain('with their comments')
		expect(notes[0]).not.toContain('trash')
	})

	test('names what cannot be read', () => {
		const changes = { moved: [], deleted: [] }
		const [note] = folderNotes({ changes, failed: [], sharedNotes: [], unreadable: ['', 'docs'] })
		expect(note).toContain('Could not read:\n- the task folder\n- docs\n')
	})

	test('says why the cloud still has the files where they were', () => {
		const failure = { reason: 'Edit permission required', willRetry: false }
		const [note] = folderNotes({ changes: { moved: [], deleted: [], failure }, failed: [], sharedNotes: [] })
		expect(note).toContain('Could not move or delete files in the cloud: Edit permission required')
		expect(note).not.toContain('tries again')
	})
})

describe('artifact file classification', () => {
	test.each([
		'artifact.md',
		'artifact.mdx',
		'artifact.txt',
		'artifact.json',
		'artifact.jsonl',
		'ARTIFACT.JSON',
		'ARTIFACT.JSONL',
	])('classifies %s as text', (fileName) => {
		expect(isTextFile(fileName)).toBe(true)
	})

	test.each(['artifact.png', 'artifact.pdf', 'artifact.json.gz'])('classifies %s as binary', (fileName) => {
		expect(isTextFile(fileName)).toBe(false)
	})
})

describe('tool name normalization', () => {
	test.each(['Read', 'read'])('recognizes %s as read', (toolName) => {
		expect(isReadTool(toolName)).toBe(true)
		expect(getOperationType(toolName)).toBe('Read')
	})

	test.each(['Write', 'write'])('recognizes %s as write', (toolName) => {
		expect(isWriteTool(toolName)).toBe(true)
		expect(getOperationType(toolName)).toBe('Write')
	})

	test.each(['Edit', 'edit', 'MultiEdit', 'multi_edit', 'apply_patch', 'apply-patch'])(
		'recognizes %s as edit family',
		(toolName) => {
			expect(isEditTool(toolName)).toBe(true)
			expect(getOperationType(toolName)).toBe('Edit')
		},
	)

	test.each(['apply_patch', 'apply-patch'])('recognizes %s as apply_patch', (toolName) => {
		expect(isApplyPatchTool(toolName)).toBe(true)
	})

	test('returns undefined for non-file tools', () => {
		expect(getOperationType('functions.agent')).toBeUndefined()
	})
})

describe('getTaskArtifactPathsFromApplyPatch', () => {
	test('returns only files under the current task artifact directory', () => {
		const cwd = '/repo'
		const taskSlug = 'core-1025-task'
		const toolInput = {
			patch_text: `*** Begin Patch
*** Update File: src/index.ts
@@
-old
+new
*** Update File: .humanlayer/tasks/core-1025-task/research.md
@@
-draft
+updated
*** Update File: .humanlayer/tasks/other-task/plan.md
@@
-old
+new
*** End Patch`,
		}

		expect(getTaskArtifactPathsFromApplyPatch(toolInput, cwd, 'task', taskSlug)).toEqual([
			'/repo/.humanlayer/tasks/core-1025-task/research.md',
		])
	})

	test('extracts add and update patch shapes seen in local conversation_events', () => {
		const cwd = '/repo'
		const addToolInput = {
			patch_text: `*** Begin Patch
*** Add File: .humanlayer/tasks/comments-test/poem.md
+At dawn the keys awake in rows,
+Soft thunder under careful hands;
*** End Patch`,
		}
		const updateToolInput = {
			patch_text: `*** Begin Patch
*** Update File: .humanlayer/tasks/comments-test/poem.md
@@
-The bugs are small, but bright and sly,
+The rough edges whisper, then recede,
*** End Patch`,
		}

		expect(getTaskArtifactPathsFromApplyPatch(addToolInput, cwd, 'task', 'comments-test')).toEqual([
			'/repo/.humanlayer/tasks/comments-test/poem.md',
		])
		expect(getTaskArtifactPathsFromApplyPatch(updateToolInput, cwd, 'task', 'comments-test')).toEqual([
			'/repo/.humanlayer/tasks/comments-test/poem.md',
		])
	})

	test('uses move destination for renamed artifact files', () => {
		const cwd = '/repo'
		const taskSlug = 'core-1025-task'
		const toolInput = {
			patch_text: `*** Begin Patch
*** Update File: .humanlayer/tasks/core-1025-task/old-plan.md
*** Move to: .humanlayer/tasks/core-1025-task/new-plan.md
@@
-old
+new
*** End Patch`,
		}

		expect(getTaskArtifactPathsFromApplyPatch(toolInput, cwd, 'task', taskSlug)).toEqual([
			'/repo/.humanlayer/tasks/core-1025-task/new-plan.md',
		])
	})

	test('knows the folder by its real path too, where the link in the repository leads', () => {
		const path = join(getArtifactStoragePath('task'), 'plan.md')
		const deletion = { patch_text: `*** Begin Patch\n*** Delete File: ${path}\n*** End Patch` }
		expect(getTaskArtifactPathsFromApplyPatch(deletion, '/repo', 'task', 'slug')).toEqual([path])
		expect(doesPatchTouchTaskFiles(deletion, '/repo', 'task', 'slug')).toBe(true)
		expect(doesPatchTouchTaskFiles(deletion, '/repo', 'other-task', 'slug')).toBe(false)
	})

	test('excludes files in the task trash root', () => {
		const cwd = '/repo'
		const taskSlug = 'core-1025-task'
		const toolInput = {
			patch_text: `*** Begin Patch
*** Update File: .humanlayer/tasks/core-1025-task/.trash/plan.md
@@
-old
+new
*** End Patch`,
		}

		expect(getTaskArtifactPathsFromApplyPatch(toolInput, cwd, 'task', taskSlug)).toEqual([])
	})
})
