import { describe, expect, test } from 'vitest'

import { artifactFinder, findHtmlAsset } from './find-artifact'

function artifact(id: string, file_name: string, former_names: string[] | null = null, created_at = 0n) {
	return { id, file_name, former_names, created_at }
}

const idsAt = (artifacts: ReturnType<typeof artifact>[], path: string) =>
	artifactFinder(artifacts)(path).map(({ id }) => id)

describe('artifactFinder', () => {
	test('finds a file by its current name', () => {
		expect(idsAt([artifact('plan', 'docs/plan.md')], 'docs/plan.md')).toEqual(['plan'])
	})

	test('finds a moved file by every path it had before', () => {
		const artifacts = [artifact('plan', 'final/plan.md', ['plan.md', 'draft/plan.md'])]
		expect(idsAt(artifacts, 'plan.md')).toEqual(['plan'])
		expect(idsAt(artifacts, 'draft/plan.md')).toEqual(['plan'])
	})

	test('prefers the file that has the name now over one that was moved away from it', () => {
		const artifacts = [artifact('moved', 'images/a.png', ['a.png'], 2n), artifact('new', 'a.png', null, 1n)]
		expect(idsAt(artifacts, 'a.png')).toEqual(['new'])
		expect(idsAt(artifacts, 'images/a.png')).toEqual(['moved'])
	})

	test('puts the file created last first if several were moved away from the same path', () => {
		const artifacts = [artifact('first', 'one.png', ['a.png'], 1n), artifact('second', 'two.png', ['a.png'], 2n)]
		expect(idsAt(artifacts, 'a.png')).toEqual(['second', 'first'])
	})

	test('finds a file that was moved back, once', () => {
		expect(idsAt([artifact('plan', 'plan.md', ['plan.md', 'docs/plan.md'])], 'plan.md')).toEqual(['plan'])
	})

	test('does not match a file of the same name in another folder', () => {
		expect(idsAt([artifact('plan', 'docs/plan.md')], 'plan.md')).toEqual([])
		expect(idsAt([artifact('plan', 'plan.md')], 'docs/plan.md')).toEqual([])
	})

	test('treats the special space in macOS screenshot names as a space, in current and old names', () => {
		const special = 'Screenshot 2026-05-14 at 1.52.00\u202FPM.png'
		const plain = 'Screenshot 2026-05-14 at 1.52.00 PM.png'
		expect(idsAt([artifact('shot', special)], plain)).toEqual(['shot'])
		expect(idsAt([artifact('shot', plain)], special)).toEqual(['shot'])
		expect(idsAt([artifact('shot', 'images/shot.png', [special])], plain)).toEqual(['shot'])
	})

	test('matches both Unicode spellings of an accented letter', () => {
		expect(idsAt([artifact('cafe', 'caf\u00e9.md')], 'cafe\u0301.md')).toEqual(['cafe'])
	})
})

describe('findHtmlAsset', () => {
	const pageAt = (file_name: string, former_names: string[] | null = null) =>
		artifact('page', file_name, former_names)

	test('finds an image next to the page', () => {
		expect(
			findHtmlAsset([artifact('chart', 'report/chart.png')], pageAt('report/index.html'), 'chart.png')?.id,
		).toBe('chart')
	})

	test('finds an image that was moved without the page', () => {
		const images = [artifact('chart', 'images/chart.png', ['chart.png'])]
		expect(findHtmlAsset(images, pageAt('index.html'), './chart.png')?.id).toBe('chart')
	})

	test('finds an image that stayed behind when the page was moved', () => {
		const page = pageAt('report/index.html', ['index.html'])
		expect(findHtmlAsset([artifact('chart', 'chart.png')], page, 'chart.png')?.id).toBe('chart')
	})

	test('finds an image when both were moved to different folders', () => {
		const page = pageAt('report/index.html', ['index.html'])
		const images = [artifact('chart', 'images/chart.png', ['chart.png'])]
		expect(findHtmlAsset(images, page, 'chart.png')?.id).toBe('chart')
	})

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
