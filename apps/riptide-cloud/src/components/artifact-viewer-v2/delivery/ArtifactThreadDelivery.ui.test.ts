import { HtmlServer } from '@effect/ui/html'
import type { ProjectedCommentThread } from '@humanlayer/ui/artifact-viewer-v2'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { ArtifactBulkDelivery } from './ArtifactBulkDelivery.ui'
import { ArtifactThreadDelivery } from './ArtifactThreadDelivery.ui'

// SAFETY: the view reads nothing from the thread.
const thread = { root: { id: 'root-1' } } as ProjectedCommentThread

const html = (render: Effect.Effect<{ html: string }>) => Effect.runPromise(render).then((r) => r.html)

it('offers a copy for each thread', async () => {
	const out = await html(
		HtmlServer.renderToHtml(ArtifactThreadDelivery, { artifactId: 'a1', fileName: 'plan.md', thread }),
	)
	expect(out).toContain('Copy for Agent')
	expect(out).not.toContain('Send to Agent')
})

it('offers a copy of the whole review', async () => {
	const out = await html(
		HtmlServer.renderToHtml(ArtifactBulkDelivery, { artifactId: 'a1', fileName: 'plan.md', threads: [thread] }),
	)
	expect(out).toContain('Copy')
	expect(out).not.toContain('Send to Agent')
})
