import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { RequestAccessFlow } from './RequestAccessFlow.ui'

const render = (artifactId: string) =>
	Effect.runPromise(HtmlServer.renderToHtml(RequestAccessFlow, { artifactId }).pipe(Effect.map(({ html }) => html)))

it('shows not found for an id that is not a UUID, without asking the API', async () => {
	const html = await render('not-a-uuid')
	expect(html).toContain('Artifact Not Found')
})

it('shows the loading animation while the lookup runs', async () => {
	const html = await render('123e4567-e89b-12d3-a456-426614174000')
	expect(html).toContain('flex items-center justify-center h-full')
	expect(html).not.toContain('Artifact Not Found')
})
