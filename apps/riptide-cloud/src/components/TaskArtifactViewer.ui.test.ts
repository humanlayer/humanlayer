import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { TaskArtifactViewer } from './TaskArtifactViewer.ui'

const render = (props: { code?: string; filePath?: string; class?: string }) =>
	Effect.runPromise(HtmlServer.renderToHtml(TaskArtifactViewer, props).pipe(Effect.map(({ html }) => html)))

it('shows the path and why nothing can be previewed before the route has an artifact', async () => {
	const html = await render({ code: '.humanlayer/tasks/abc/report.html', class: 'my-class' })
	expect(html).toContain('report.html')
	expect(html).toContain('could not determine artifact ID')
	expect(html).toContain('my-class')
})

it('falls back to filePath when there is no code', async () => {
	const html = await render({ filePath: 'shot.png' })
	expect(html).toContain('<pre')
	expect(html).toContain('shot.png')
})
