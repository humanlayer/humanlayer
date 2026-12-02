import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { TabsContent, type TabsParts } from '@humanlayer/ui/components/tabs.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema } from 'effect'

import type { SidebarTab } from '@/components/sidebar-widget/sidebar-tabs'
import type { TaskDiffReviewModel } from '@/hooks/diffs/useTaskDiffReviewModel.ui'
import type { DiffReviewPlacement } from '@/hooks/stores/taskDiffReviewStore'
import { TaskDiffVisibilityStoreSchema } from '@/hooks/stores/taskDiffVisibilityStore.ui'

import { TaskDiffChangesContent } from './TaskDiffChangesContent.ui'
import { TaskDiffReviewWorkspace } from './TaskDiffReviewWorkspace.ui'

const WorkspaceMessage = UiSchema.TaggedEnum({
	RequestedCloseWorkspace: {},
	RequestedOpenFullscreen: {},
})

const WorkspaceEvents = UiSchema.TaggedEnum({ RequestedClose: {} })

const OpenFullscreen = Command.make(
	'app/diffs/OpenSessionDiffFullscreen',
	{ args: { model: opaque<TaskDiffReviewModel>() } },
	({ model }) =>
		Effect.sync(() => {
			model.openFullscreen()
		}).pipe(Effect.as(Component.noop)),
)

// The workspace of the Diffs tab: the fullscreen toggle opens fullscreen through the model, as the React tab passed `model.openFullscreen`.
const SessionDiffSidebarWorkspace = Html.component({
	name: 'SessionDiffSidebarWorkspace',
	props: Schema.Struct({
		model: opaque<TaskDiffReviewModel>(),
		sessionId: Schema.String,
		visibilityStore: TaskDiffVisibilityStoreSchema,
	}),
	model: Schema.Struct({}),
	message: WorkspaceMessage,
	events: WorkspaceEvents,
	restore: false,
}).make({
	init: () => ({}),
	update: {
		RequestedCloseWorkspace: ($) => $.emit(WorkspaceEvents.RequestedClose()),
		RequestedOpenFullscreen: ($) => $.run(OpenFullscreen.make({ model: $.props.model })),
	},
	view: (h) =>
		TaskDiffReviewWorkspace(h, {
			props: {
				model: h.props.model,
				visibilityStore: h.props.visibilityStore,
				deliveryTarget: { kind: 'session', sessionId: h.props.sessionId },
			},
			onEmit: {
				RequestedClose: () => WorkspaceMessage.RequestedCloseWorkspace(),
				RequestedToggleFullscreen: () => WorkspaceMessage.RequestedOpenFullscreen(),
			},
		}),
})

const PANEL_CLASS = 'mt-0 min-h-0 flex-1 overflow-hidden data-[state=active]:flex data-[state=active]:flex-col'

/**
 * Composes the session sidebar's Changes and Diffs tab bodies. It returns the two panels for the caller to spread into the
 * tabs' root (`TabsRoot(h, tabs).children(..., SessionDiffSidebarTabs(h, tabs, { ... }))`): the `changes` and `diffs`
 * entries must be in the owner's `tabs`. Read `visibilityStore` from the nearest `TaskDiffVisibilityStoreProvider`.
 * `onOpenPlacement(placement)` is the message for a file opened in a placement, `onReviewClose()` the one for the
 * workspace's close.
 */
export const SessionDiffSidebarTabs = <Msg>(
	h: Html.H<Msg>,
	tabs: TabsParts,
	input: {
		readonly activeTab: SidebarTab
		readonly model: TaskDiffReviewModel
		readonly sessionId: string
		readonly visibilityStore: typeof TaskDiffVisibilityStoreSchema.Type
		readonly onOpenPlacement: (placement: DiffReviewPlacement) => Msg | undefined
		readonly onReviewClose: () => Msg | undefined
	},
) => [
	TabsContent(h, tabs, { value: 'changes', class: PANEL_CLASS })?.children(
		input.activeTab === 'changes'
			? TaskDiffChangesContent(h, {
					props: { model: input.model, allowPrimary: true, visibilityStore: input.visibilityStore },
					onEmit: { RequestedOpenPlacement: ({ placement }) => input.onOpenPlacement(placement) },
				})
			: null,
	),
	TabsContent(h, tabs, { value: 'diffs', class: PANEL_CLASS })?.children(
		input.activeTab === 'diffs' && input.model.activePlacement === 'sidebar'
			? SessionDiffSidebarWorkspace(h, {
					props: { model: input.model, sessionId: input.sessionId, visibilityStore: input.visibilityStore },
					onEmit: { RequestedClose: () => input.onReviewClose() },
				})
			: null,
	),
]
