import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { ArtifactImagePreview, TaskArtifactMarkdownElement } from './TaskArtifactInline.ui'

const render = <C extends Parameters<typeof HtmlServer.renderToHtml>[0]>(
	component: C,
	props: Parameters<typeof HtmlServer.renderToHtml<C>>[1],
) => Effect.runPromise(HtmlServer.renderToHtml(component, props).pipe(Effect.map(({ html }) => html)))

it('draws the image in spans only, with the expand button, and no dialog while closed', async () => {
	const html = await render(ArtifactImagePreview, {
		url: 'https://example.com/shot.png',
		alt: 'Shot',
		imageClass: 'max-h-96',
	})
	expect(html).toContain('src="https://example.com/shot.png"')
	expect(html).toContain('title="Shot"')
	expect(html).toContain('max-h-96')
	expect(html).toContain('aria-label="Expand to fullscreen"')
	expect(html).toContain('contenteditable="false"')
	expect(html).not.toContain('<dialog')
	expect(html).not.toContain('<div')
})

it('draws a chip for a path on the host, named by its file', async () => {
	const html = await render(TaskArtifactMarkdownElement, { path: '/tmp/screens/shot.png', sessionTaskId: null })
	expect(html).toContain('data-testid="host-image-chip"')
	expect(html).toContain('/tmp/screens/shot.png is on the host.')
	expect(html).toContain('>shot.png<')
})

it('draws the path as code for a task artifact when nothing is synced', async () => {
	const html = await render(TaskArtifactMarkdownElement, {
		path: '.humanlayer/tasks/shared-demo/preview.html',
		sessionTaskId: null,
	})
	expect(html).toContain('<code>.humanlayer/tasks/shared-demo/preview.html</code>')
})
