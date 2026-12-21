import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'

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
})
