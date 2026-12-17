import { expect, test } from 'vitest'

import { findArtifact } from './find-artifact'

const artifact = (id: string, file_name: string, former_names: string[] | null = null, created_at = 1n) => ({
	id,
	file_name,
	former_names,
	created_at,
})

test('finds a file by its name, whatever kind of space is in it', () => {
	expect(findArtifact([artifact('shot', 'Shot at 9.41\u202fAM.png')], 'Shot at 9.41 AM.png')?.id).toBe('shot')
})

test('finds a moved file by a path it had before, unless another file has that name now', () => {
	const moved = artifact('moved', 'images/a.png', ['a.png'], 2n)
	expect(findArtifact([moved], 'a.png')?.id).toBe('moved')
	expect(findArtifact([moved, artifact('new', 'a.png')], 'a.png')?.id).toBe('new')
	expect(findArtifact([moved], 'b.png')).toBeUndefined()
})

test('takes the file created last if several were moved away from the path', () => {
	const artifacts = [artifact('first', 'one.png', ['a.png'], 1n), artifact('second', 'two.png', ['a.png'], 2n)]
	expect(findArtifact(artifacts, 'a.png')?.id).toBe('second')
})
