import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { MarkdownViewerWithTaskArtifact } from '../MarkdownViewerWithTaskArtifact.ui'

// Without a sync the task-artifact block shows its path as code, in React and in the port.
export const TASK_ARTIFACT_SAMPLE = `# Plan

A paragraph with **bold** and \`inline code\`.

\`\`\`task-artifact
plans/launch-plan.html
\`\`\`

- [x] Done task
- [ ] Open task
`

export const MarkdownViewerWithTaskArtifactDemo = Html.component({
	name: 'MarkdownViewerWithTaskArtifactDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.div
			.class('w-[720px] p-4')
			.children(MarkdownViewerWithTaskArtifact(h, { key: 'viewer', props: { content: TASK_ARTIFACT_SAMPLE } })),
})
