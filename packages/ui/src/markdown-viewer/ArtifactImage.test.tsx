import { EditorContent } from '@tiptap/react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'

import { useMarkdownViewerV2Editor } from '../artifact-viewer-v2/viewer/useMarkdownViewerV2Editor'
import type { ArtifactImageProps, ArtifactImageRenderer } from './ArtifactImage'

afterEach(cleanup)

function Viewer({ content, imageRenderer }: { content: string; imageRenderer?: ArtifactImageRenderer }) {
	const editor = useMarkdownViewerV2Editor({ content, imageRenderer })
	return <EditorContent editor={editor} />
}

function FileImage({ src, alt }: ArtifactImageProps) {
	return <span data-testid="file-image" data-src={src} data-alt={alt} />
}

describe('images in the document viewer', () => {
	test('the app draws them from the path as the document wrote it', async () => {
		render(<Viewer content={'# Plan\n\n![Login page](screenshots/a.png)\n'} imageRenderer={FileImage} />)
		const image = await screen.findByTestId('file-image')
		expect(image).toHaveAttribute('data-src', 'screenshots/a.png')
		expect(image).toHaveAttribute('data-alt', 'Login page')
	})

	test('without a renderer they load their path as written', () => {
		const { container } = render(<Viewer content={'![Login page](https://example.com/a.png)\n'} />)
		expect(container.querySelector('img')).toHaveAttribute('src', 'https://example.com/a.png')
	})
})
