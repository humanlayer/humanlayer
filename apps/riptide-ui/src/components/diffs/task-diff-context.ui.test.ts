import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

import { SessionDiffReviewSurface } from './SessionDiffReviewSurface.ui'
import type { TaskDiffResource } from './task-diff-context.ui'
import { TaskDiffProvider } from './task-diff-context.ui'
import { TaskMainDiffReviewSurface } from './TaskMainDiffReviewSurface.ui'

const resource = {
	taskId: 'task-1',
	organizationId: 'org-1',
	workspaceId: null,
	workspaceState: null,
	// SAFETY: the reader below only reads taskId.
	databases: {} as TaskDiffResource['databases'],
	filesStatus: 'ready',
	filesError: null,
	protocol: 'probing',
	versionsStatus: 'loading',
	versionsError: null,
} satisfies TaskDiffResource

const Reader = Html.component({
	name: 'TaskDiffReader',
	model: Schema.Struct({}),
	message: Schema.Never,
	reads: { taskDiff: TaskDiffProvider },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => h.span.children(h.reads.taskDiff.taskId),
})

const Demo = Html.component({
	name: 'TaskDiffDemo',
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.div.children(
			TaskDiffProvider(h, { props: { resource }, view: () => Reader(h, {}) }),
			SessionDiffReviewSurface({
				mode: 'diff',
				conversation: h.p.children('conversation'),
				diff: h.p.children('diff'),
				prompt: h.p.children('prompt'),
			}),
			TaskMainDiffReviewSurface({
				active: false,
				overview: h.p.children('overview'),
				review: h.p.children('review'),
			}),
		),
})

describe('task diff provider and surfaces', () => {
	test('a reader below the provider sees the resource, and the surfaces pick their side', async () => {
		const { html } = await Effect.runPromise(HtmlServer.renderToHtml(Demo, {}))
		expect(html).toContain('<span>task-1</span>')
		expect(html).toContain('<p>diff</p><p>prompt</p>')
		expect(html).not.toContain('conversation')
		expect(html).toContain('<p>overview</p>')
		expect(html).not.toContain('review</p>')
	})
})
