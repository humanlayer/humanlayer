import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { MarkdownViewerV2 } from './MarkdownViewerV2'
import { useMarkdownViewerV2Editor } from './useMarkdownViewerV2Editor'

afterEach(cleanup)

function Viewer({ content }: { content: string }) {
	const editor = useMarkdownViewerV2Editor({ content })
	return <MarkdownViewerV2 editor={editor} />
}

describe('links in the document viewer', () => {
	test('keep a path in a folder, the form agents write most', async () => {
		render(<Viewer content={'[mock](mocks/a.html) [dot](./mocks/a.html)\n'} />)
		expect(await screen.findByText('mock')).toHaveAttribute('href', 'mocks/a.html')
		expect(screen.getByText('dot')).toHaveAttribute('href', './mocks/a.html')
	})

	test('an anchor scrolls to the heading with that GitHub slug, in this page', async () => {
		render(<Viewer content={'[jump](#heading-two)\n\n# Heading one\n\n## Heading two\n'} />)
		const link = await screen.findByText('jump')
		const heading = screen.getByRole('heading', { name: 'Heading two' })
		heading.scrollIntoView = vi.fn()
		const click = new MouseEvent('click', { bubbles: true, cancelable: true })
		fireEvent(link, click)
		expect(heading.scrollIntoView).toHaveBeenCalled()
		expect(click.defaultPrevented).toBe(true)
	})
})
