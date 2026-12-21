import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { MarkdownViewerV2 } from './MarkdownViewerV2'
import { useMarkdownViewerV2Editor } from './useMarkdownViewerV2Editor'

afterEach(cleanup)

function Viewer({ content, onHeadingNavigate }: { content: string; onHeadingNavigate?: (id: string) => boolean }) {
	const editor = useMarkdownViewerV2Editor({ content })
	return <MarkdownViewerV2 editor={editor} onHeadingNavigate={onHeadingNavigate} />
}

describe('links in the document viewer', () => {
	test('keep a path in a folder, the form agents write most', async () => {
		render(
			<Viewer
				content={
					'[mock](mocks/a.html) [spec](specs/spec.md) [shot](notes/a.png) [dot](./mocks/a.html) [plan](plan.md)\n'
				}
			/>,
		)
		expect(await screen.findByText('mock')).toHaveAttribute('href', 'mocks/a.html')
		expect(screen.getByText('spec')).toHaveAttribute('href', 'specs/spec.md')
		expect(screen.getByText('shot')).toHaveAttribute('href', 'notes/a.png')
		expect(screen.getByText('dot')).toHaveAttribute('href', './mocks/a.html')
		expect(screen.getByText('plan')).toHaveAttribute('href', 'plan.md')
	})

	test('still drop a script address', async () => {
		render(<Viewer content={'[run](javascript:alert(1))\n'} />)
		expect(await screen.findByText('run')).toHaveAttribute('href', '')
	})

	test('an anchor scrolls to the heading with that GitHub slug, in this page', async () => {
		render(<Viewer content={'[jump](#heading-two)\n\n# Heading one\n\n## Heading two\n'} />)
		const link = await screen.findByText('jump')
		const heading = screen.getByRole('heading', { name: 'Heading two' })
		const scrollIntoView = vi.fn()
		heading.scrollIntoView = scrollIntoView
		const click = new MouseEvent('click', { bubbles: true, cancelable: true })
		fireEvent(link, click)
		expect(scrollIntoView).toHaveBeenCalled()
		// A new tab of the same page is not what the link means.
		expect(click.defaultPrevented).toBe(true)
	})

	test('an anchor goes to the heading through the host, which opens a folded section first', async () => {
		const onHeadingNavigate = vi.fn(() => true)
		render(<Viewer content={'[jump](#heading-two)\n\n# Heading one\n\n## Heading two\n'} onHeadingNavigate={onHeadingNavigate} />)
		const link = await screen.findByText('jump')
		const heading = screen.getByRole('heading', { name: 'Heading two' })
		heading.scrollIntoView = vi.fn()
		fireEvent.click(link)
		expect(onHeadingNavigate).toHaveBeenCalledWith('h2-heading-two')
		expect(heading.scrollIntoView).not.toHaveBeenCalled()
	})
})
