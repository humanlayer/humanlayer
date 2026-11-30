import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import type { SidebarTab } from '@/components/sidebar-widget/sidebar-tabs'

import { SidebarWidget, SidebarWidgetView } from '../SidebarWidget.ui'
import { MOCK_EVENTS, MOCK_TODOS } from './sidebar-widget.fixtures'

const Message = UiSchema.TaggedEnum({
	ChangedSidebarTab: { tab: opaque<SidebarTab>() },
	CopiedWorkspaceNode: {},
})

export const SidebarWidgetPairDemo = Html.component({
	name: 'SidebarWidgetPairDemo',
	props: Schema.Struct({
		initialTab: opaque<SidebarTab>(),
		showTodos: Schema.Boolean,
		tipPhase: Schema.optional(Schema.String),
		githubFailingChecks: Schema.optional(Schema.Number),
		isRunning: Schema.Boolean,
	}),
	model: Schema.Struct({ tab: opaque<SidebarTab>() }),
	message: Message,
}).make({
	init: ({ props }) => ({ tab: props.initialTab }),
	update: {
		ChangedSidebarTab: ($, { tab }) => $.evolve({ tab }),
		CopiedWorkspaceNode: ($) => $.model,
	},
	view: (h, model) =>
		SidebarWidget(h, {
			props: {
				activeTab: model.tab,
				events: h.props.showTodos || h.props.tipPhase !== undefined ? MOCK_EVENTS : [],
				focusedEventId: null,
				isRunning: h.props.isRunning,
				todos: h.props.showTodos ? MOCK_TODOS : [],
				artifacts: [],
				workspaceState: null,
				workflowSessions: [],
				workflowPhases: [],
				tipPhase: h.props.tipPhase,
				githubTab:
					h.props.githubFailingChecks === undefined
						? undefined
						: { failingCheckCount: h.props.githubFailingChecks, attention: null },
				scratchPadStorageKey: 'storybook-sidebar-scratch-pad',
				scratchPadEnabled: true,
				className: 'w-full h-full',
			},
			onEmit: { RequestedTab: ({ tab }) => Message.ChangedSidebarTab({ tab }) },
			view: (sidebar) =>
				SidebarWidgetView(h, sidebar, {
					onArtifactSelect: () => undefined,
					onArtifactClose: undefined,
					onArtifactViewMode: () => undefined,
					onCopyWorkspaceNode: () => Message.CopiedWorkspaceNode(),
					onScratchPadCycleForward: undefined,
					onScratchPadCycleBackward: undefined,
					onAutoAdvanceToggle: () => undefined,
				}),
		}),
})
