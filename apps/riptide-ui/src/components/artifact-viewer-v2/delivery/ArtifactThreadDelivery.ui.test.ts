import { HtmlServer } from '@effect/ui/html'
import type { ProjectedCommentThread } from '@humanlayer/ui/artifact-viewer-v2'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { ArtifactThreadDelivery } from './ArtifactThreadDelivery.ui'

// SAFETY: the view reads nothing from the thread.
const thread = { root: { id: 'root-1' } } as ProjectedCommentThread

const draw = (
	capability: { kind: 'send'; sessionId: string } | { kind: 'queue'; sessionId: string } | { kind: 'copy' },
) =>
	Effect.runPromise(
		HtmlServer.renderToHtml(ArtifactThreadDelivery, {
			artifactId: 'a1',
			fileName: 'plan.md',
			delivery: { capability, resolveBatch: () => Promise.resolve() },
			thread,
		}),
	).then(({ html }) => html)

describe('ArtifactThreadDelivery', () => {
	it('offers send to the agent for a session', async () => {
		const html = await draw({ kind: 'send', sessionId: 's1' })
		expect(html).toContain('Send to Agent')
		expect(html).not.toContain('Copy for Agent')
	})

	it('offers a copy when no agent can take it', async () => {
		const html = await draw({ kind: 'copy' })
		expect(html).toContain('Copy for Agent')
	})
})
