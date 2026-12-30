import { describe, expect, it } from 'vitest'

import { isReservedArtifactTrashSubpath, isSyncableSubpath } from './rules.ts'

describe('the task folder trash', () => {
	it('is never synced, in any case, as the server refuses every spelling', () => {
		for (const path of ['.trash/a.md', '.Trash/a.md', '.TRASH/notes/a.md', '.trash\\a.md'])
			expect([path, isReservedArtifactTrashSubpath(path), isSyncableSubpath(path)]).toEqual([path, true, false])
	})

	it('is only the top folder', () => {
		for (const path of ['notes/.trash/a.md', '.trash.md', 'trash/a.md'])
			expect([path, isReservedArtifactTrashSubpath(path)]).toEqual([path, false])
	})
})
