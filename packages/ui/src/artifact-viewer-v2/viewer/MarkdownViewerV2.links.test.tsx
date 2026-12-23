import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'

import { MarkdownViewerV2 } from './MarkdownViewerV2'
import { useMarkdownViewerV2Editor } from './useMarkdownViewerV2Editor'

afterEach(cleanup)

function Viewer({ content }: { content: string }) {
	const editor = useMarkdownViewerV2Editor({ content })
	return <MarkdownViewerV2 editor={editor} />
}

test('links keep a path to another file of the task, and never run code', async () => {
	render(<Viewer content={'[mock](mocks/a.html) [code](javascript:alert(1))\n'} />)
	expect(await screen.findByText('mock')).toHaveAttribute('href', 'mocks/a.html')
	expect(document.querySelector('a[href*="script"]')).toBeNull()
})
