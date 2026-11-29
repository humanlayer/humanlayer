import type { ProjectedCommentThread } from '@humanlayer/ui/artifact-viewer-v2'
import { expect, it } from 'vitest'

import { bulkArtifactFeedbackExporter } from './useBulkArtifactDelivery.ui'
import { threadArtifactFeedbackExporter } from './useThreadArtifactDelivery.ui'

// SAFETY: the exporters read only the fields given here; the cast skips the database row's other columns.
const openThread = (id: string, resolved: boolean) =>
	({
		root: {
			id,
			is_deleted: false,
			is_resolved: resolved,
			anchor_json: null,
			content_text: 'Please clarify.',
			created_by_user_id: 'u1',
		},
		replies: [],
		authorName: 'Ada',
		authorAvatarUrl: null,
		participants: [],
		placement: { status: 'outdated' },
	}) as unknown as ProjectedCommentThread

it('exports every open thread for the bulk delivery', () => {
	const feedback = bulkArtifactFeedbackExporter({
		artifactId: 'a1',
		fileName: 'plan.md',
		threads: [openThread('c1', false), openThread('c2', true), openThread('c3', false)],
	})()
	expect(feedback.rootCommentIds).toEqual(['c1', 'c3'])
	expect(feedback.markdown).toContain('<comments for="plan.md">')
})

it('exports the one thread for the thread delivery, and nothing once it is resolved', () => {
	const open = threadArtifactFeedbackExporter({
		artifactId: 'a1',
		fileName: 'plan.md',
		thread: openThread('c1', false),
	})()
	expect(open?.rootCommentIds).toEqual(['c1'])
	const resolved = threadArtifactFeedbackExporter({
		artifactId: 'a1',
		fileName: 'plan.md',
		thread: openThread('c1', true),
	})()
	expect(resolved).toBeNull()
})
