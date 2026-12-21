import { describe, expect, test } from 'vitest'

import { findAnchoredHeading, headingSlug } from './heading-anchor'

describe('headingSlug', () => {
	test('makes the anchor GitHub makes', () => {
		expect(headingSlug('Heading two')).toBe('heading-two')
		expect(headingSlug('What’s new? (v2.1)')).toBe('whats-new-v21')
		expect(headingSlug('Step 1 -- set up')).toBe('step-1----set-up')
		expect(headingSlug('snake_case and Ünïcode')).toBe('snake_case-and-ünïcode')
	})
})

describe('findAnchoredHeading', () => {
	function page(html: string) {
		const root = document.createElement('div')
		root.innerHTML = html
		return root
	}

	test('finds the heading an anchor names, counting repeats as GitHub does', () => {
		const root = page('<h1>Notes</h1><h2>Notes</h2><h3>Notes</h3><h2>Heading two</h2>')
		expect(findAnchoredHeading(root, '#heading-two')?.textContent).toBe('Heading two')
		expect(findAnchoredHeading(root, '#notes')?.tagName).toBe('H1')
		expect(findAnchoredHeading(root, '#notes-1')?.tagName).toBe('H2')
		expect(findAnchoredHeading(root, '#notes-2')?.tagName).toBe('H3')
	})

	test('reads an encoded anchor, and finds nothing for an unknown one', () => {
		const root = page('<h2>Über uns</h2>')
		expect(findAnchoredHeading(root, '#%C3%BCber-uns')?.textContent).toBe('Über uns')
		expect(findAnchoredHeading(root, '#missing')).toBeUndefined()
		expect(findAnchoredHeading(root, '#%E0%A4%A')).toBeUndefined()
	})

	test('skips headings in excluded elements, so they neither match nor count as repeats', () => {
		const root = page('<div class="removed"><h2>Setup</h2></div><h2>Setup</h2><h2>Setup</h2>')
		const [removed, first, second] = root.querySelectorAll('h2')
		expect(findAnchoredHeading(root, '#setup', { exclude: '.removed' })).toBe(first)
		expect(findAnchoredHeading(root, '#setup-1', { exclude: '.removed' })).toBe(second)
		expect(findAnchoredHeading(root, '#setup')).toBe(removed)
	})
})
