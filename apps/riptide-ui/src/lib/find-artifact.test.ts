import { describe, expect, test } from 'vitest'

import { artifactFinder, findHtmlAsset } from './find-artifact'

function artifact(id: string, file_name: string, former_names: string[] | null = null, created_at = 0n) {
	return { id, file_name, former_names, created_at }
}

const idsAt = (artifacts: ReturnType<typeof artifact>[], path: string) =>
	artifactFinder(artifacts)(path).map(({ id }) => id)

describe('artifactFinder', () => {
	test('finds a moved file by an old path, after the file that has that name now', () => {
		const artifacts = [
			artifact('moved', 'images/a.png', ['a.png', 'draft/a.png'], 2n),
			artifact('new', 'a.png', null, 1n),
		]
		expect(idsAt(artifacts, 'a.png')).toEqual(['new'])
		expect(idsAt(artifacts, 'draft/a.png')).toEqual(['moved'])
		expect(idsAt(artifacts, 'other/a.png')).toEqual([])
	})

	test('matches the special space in macOS screenshot names and both spellings of an accent', () => {
		const special = 'Screenshot 2026-05-14 at 1.52.00\u202FPM.png'
		expect(idsAt([artifact('shot', 'images/shot.png', [special])], special.replace('\u202F', ' '))).toEqual([
			'shot',
		])
		expect(idsAt([artifact('cafe', 'caf\u00e9.md')], 'cafe\u0301.md')).toEqual(['cafe'])
	})
})

describe('findHtmlAsset', () => {
	const pageAt = (file_name: string, former_names: string[] | null = null) =>
		artifact('page', file_name, former_names)

	test('looks next to the page first, then in the folder it left last', () => {
		const page = pageAt('c/index.html', ['a/index.html', 'b/index.html'])
		const images = [artifact('a', 'a/chart.png'), artifact('b', 'b/chart.png'), artifact('c', 'c/chart.png')]
		expect(findHtmlAsset(images, page, 'chart.png')?.id).toBe('c')
		expect(findHtmlAsset(images.slice(0, 2), page, 'chart.png')?.id).toBe('b')
		expect(findHtmlAsset(images.slice(0, 1), page, 'chart.png')?.id).toBe('a')
	})

	test('finds nothing for an unknown file or a link out of the task folder', () => {
		const images = [artifact('chart', 'chart.png')]
		expect(findHtmlAsset(images, pageAt('index.html'), 'other.png')).toBeUndefined()
		expect(findHtmlAsset(images, pageAt('index.html'), '../chart.png')).toBeUndefined()
	})
})
