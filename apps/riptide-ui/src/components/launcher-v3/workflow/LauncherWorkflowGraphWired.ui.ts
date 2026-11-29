import { Html } from '@effect/ui/html'
import type { ResolvedTaskWorkflowType, WorktreeTiming } from '@humanlayer/schemas/effect/taskconfiguration'
import { WorkflowGraphLite } from '@humanlayer/ui/components/workflow-graph'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { MountReact } from '@humanlayer/ui/effect-ui/react-mount'
import { Schema } from 'effect'
import { createElement } from 'react'

import { getWorkflowPhases } from '@/lib/workflow-phases'
import { getLauncherWorkflowAutoAdvanceEdges, workflowLabel } from '@/modules/launcher-v3/launcher-v3-workflow'

// The form's `workflowType`, `autoAdvance`, `worktreeTiming` and `graphRevealed` values come in as props.
export const LauncherWorkflowGraphWiredProps = Schema.Struct({
	workflowType: opaque<ResolvedTaskWorkflowType>(),
	autoAdvance: Schema.Boolean,
	worktreeTiming: opaque<WorktreeTiming>(),
	graphRevealed: Schema.Boolean,
})

// The xyflow graph stays on React: it is hosted in the div that held it in the React tree.
// `LauncherWorkflowGraphWired(h, { props: { workflowType, autoAdvance, worktreeTiming, graphRevealed } })`.
export const LauncherWorkflowGraphWired = Html.component({
	name: 'LauncherWorkflowGraphWired',
	props: LauncherWorkflowGraphWiredProps,
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	view: (h) => {
		const { workflowType, autoAdvance, worktreeTiming, graphRevealed } = h.props
		const phases = getWorkflowPhases(workflowType, worktreeTiming)
		if (!graphRevealed || workflowType === 'freeform' || phases.length === 0) {
			return h.text('')
		}
		const edges = getLauncherWorkflowAutoAdvanceEdges({ workflowType, autoAdvance }, worktreeTiming)

		return h.section
			.class('mt-3 h-24 w-full min-w-0 overflow-hidden border border-[var(--terminal-accent)]/25 bg-foreground/5')
			.children(
				h.h2
					.class('px-3 pt-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground')
					.children(`${workflowLabel({ workflowType, autoAdvance })} workflow`),
				h.div.class('h-[calc(100%-1.75rem)] min-w-0').onMount(
					MountReact({
						render: () =>
							createElement(WorkflowGraphLite, {
								sessions: [],
								phases,
								autoAdvanceEdges: edges,
								static: true,
								compactStaticPreview: true,
								direction: 'LR',
								fullscreenDirection: 'LR',
								controlsPosition: 'header-right',
							}),
					}),
				),
			)
	},
})
