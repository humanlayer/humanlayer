import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Task } from '@humanlayer/db/tables/tasks'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { UiProvider } from '@/minimalist/lib/ui-state.ui'

import { ArtifactsPage } from '../ArtifactsPage.ui'
import { SidePanel } from '../SidePanel.ui'

export const PANEL_TASK_ID = 'panel-task'

// SAFETY: a story: the panel reads only these columns of a task, and a task with no workspace has no diff to review.
export const PANEL_TASK = {
	id: PANEL_TASK_ID,
	name: 'Fix the flaky test',
	workspace_id: null,
	workspace_state: null,
	organization_id: 'org',
	resource_owner_user_id: 'owner-user',
} as Task

const artifact = (id: string, fileName: string): TaskArtifact => ({
	id,
	file_name: fileName,
	task_id: PANEL_TASK_ID,
	task_slug: 'fix-the-flaky-test',
	last_updated_at: 1_700_000_000_000n,
	resource_owner_user_id: 'owner-user',
	share_key: null,
	share_enabled: null,
})

export const PANEL_ARTIFACTS: TaskArtifact[] = [artifact('a1', 'plan.md'), artifact('a2', 'notes.md')]

export const ArtifactsPagePairDemo = Html.component({
	name: 'ArtifactsPagePairDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	view: (h) => UiProvider(h, { props: {}, view: () => ArtifactsPage(h, { props: {} }) }),
})

const SidePanelDemoMessage = UiSchema.TaggedEnum({ RequestedCloseSidePanel: {} })

export const SidePanelPairDemo = Html.component({
	name: 'SidePanelPairDemo',
	props: Schema.Struct({ artifacts: opaque<TaskArtifact[]>() }),
	model: Schema.Struct({}),
	message: SidePanelDemoMessage,
}).make({
	init: () => ({}),
	update: { RequestedCloseSidePanel: ($) => $.model },
	view: (h) =>
		UiProvider(h, {
			props: {},
			view: () =>
				SidePanel(h, {
					props: {
						task: PANEL_TASK,
						preferred: null,
						requested: null,
						sessionId: 'session',
						artifacts: h.props.artifacts,
					},
					onEmit: { RequestedClose: () => SidePanelDemoMessage.RequestedCloseSidePanel() },
				}),
		}),
})
