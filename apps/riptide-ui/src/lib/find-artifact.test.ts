import { describe, expect, test } from 'vitest'

import { artifactFinder, findHtmlAsset } from './find-artifact'

function artifact(id: string, file_name: string, former_names: string[] | null = null, created_at = 0n) {
	return { id, file_name, former_names, created_at }
}

describe('finding an artifact by path', () => {
	test('finds a moved file by an old path, after the file that has that name now', () => {
		const artifacts = [artifact('moved', 'images/a.png', ['a.png', 'draft/a.png'], 2n), artifact('new', 'a.png')]
		const idsAt = (path: string) => artifactFinder(artifacts)(path).map(({ id }) => id)
		expect(idsAt('a.png')).toEqual(['new'])
		expect(idsAt('draft/a.png')).toEqual(['moved'])
	})

	test('finds nothing for a link out of the task folder from a page', () => {
		const images = [artifact('chart', 'chart.png')]
		expect(findHtmlAsset(images, artifact('page', 'index.html'), 'chart.png')?.id).toBe('chart')
		expect(findHtmlAsset(images, artifact('page', 'index.html'), '../chart.png')).toBeUndefined()
	})
})
