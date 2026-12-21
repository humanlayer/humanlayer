import { describe, expect, test } from 'vitest'

import { findAnchoredHeading, headingSlug } from './heading-anchor'

function page(html: string) {
	const root = document.createElement('div')
	root.innerHTML = html
	return root
}

describe('heading anchors', () => {
	test('make the slug GitHub makes', () => {
		expect(headingSlug('What’s new? (v2.1)')).toBe('whats-new-v21')
		expect(headingSlug('snake_case and Ünïcode')).toBe('snake_case-and-ünïcode')
	})

	test('find the heading an anchor names, counting repeats as GitHub does', () => {
		const root = page('<h1>Notes</h1><h2>Notes</h2><h2>Über uns</h2>')
		expect(findAnchoredHeading(root, '#notes')?.tagName).toBe('H1')
		expect(findAnchoredHeading(root, '#notes-1')?.tagName).toBe('H2')
		expect(findAnchoredHeading(root, '#%C3%BCber-uns')?.textContent).toBe('Über uns')
		expect(findAnchoredHeading(root, '#missing')).toBeUndefined()
	})

	test('skip headings in excluded elements, so they neither match nor count as repeats', () => {
		const root = page('<div class="removed"><h2>Setup</h2></div><h2>Setup</h2><h2>Setup</h2>')
		const [, first, second] = root.querySelectorAll('h2')
		expect(findAnchoredHeading(root, '#setup', { exclude: '.removed' })).toBe(first)
		expect(findAnchoredHeading(root, '#setup-1', { exclude: '.removed' })).toBe(second)
	})
})
