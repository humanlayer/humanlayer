import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema } from 'effect'

import { RIGHT_PANE_FOCUS_SURFACE_ATTRIBUTE } from '@/components/keyboard-focus-transfer'
import { RightPaneControllerRegistration } from '@/components/RightPaneControllerRegistration.ui'
import { deriveSessionArtifactHost } from '@/components/session-detail/session-artifact-host'
import type { SessionDetailContextValue } from '@/components/session-detail/SessionDetailProvider.ui'
import { RightSidebarToggleButton } from '@/components/sidebar-widget/RightSidebarToggleButton.ui'
import { SidebarWidgetHeaderStrip } from '@/components/sidebar-widget/SidebarWidgetHeaderStrip.ui'
import { WiredSidebarWidget } from '@/components/sidebar-widget/WiredSidebarWidget.ui'
import { WiredSessionHostControl } from '@/components/WiredSessionHostControl.ui'
import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import type { TaskDiffReviewModel } from '@/hooks/diffs/useTaskDiffReviewModel.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { TaskDiffVisibilityStoreSchema } from '@/hooks/stores/taskDiffVisibilityStore.ui'

/**
 * The sidebar panel's entry in the page's resizable group: `ResizablePanel(h, group, { id: 'sidebar' })` draws it and
 * `SessionSidebarPanel` goes inside. `reportsResize` stands for the panel's `onResize`: the page maps the group's
 * `ResizedPanel({ panel: 'sidebar', asPercentage })` to `artifactPanel.handleRightSidebarResize(asPercentage)`.
 */
export const SESSION_SIDEBAR_PANEL_CONFIG = {
	id: 'sidebar',
	defaultSize: '20%',
	collapsible: true,
	collapsedSize: 0,
	reportsResize: true,
} as const

// The session detail and the review model are React contexts with no bridge key, so the host reads them and passes them in.
// `taskDiffReview` and `visibilityStore` are `null` while the session has no task.
export const SessionSidebarPanelProps = Schema.Struct({
	pendingFullscreenArtifactId: Schema.optional(Schema.String),
	detail: opaque<SessionDetailContextValue>(),
	taskDiffReview: Schema.NullOr(opaque<TaskDiffReviewModel>()),
	visibilityStore: Schema.NullOr(TaskDiffVisibilityStoreSchema),
})

const SessionSidebarPanelModel = Schema.Struct({ initialCommitDone: Schema.Boolean })

const SessionSidebarPanelMessage = UiSchema.TaggedEnum({
	CompletedInitialCommit: {},
	RequestedCollapse: {},
	RequestedExpand: {},
})

// `useMountEffect(() => setInitialCommitDone(true))`: the boundary activates one commit after the first, so it pushes
// above the page's SESSION_DETAIL boundary.
const WaitForInitialCommit = Command.make('app/session-detail/WaitForSidebarInitialCommit', { args: {} }, () =>
	Effect.sleep(0).pipe(Effect.as(SessionSidebarPanelMessage.CompletedInitialCommit())),
)

// `artifactPanel.collapseSidebar` and `expandSidebar` are handlers of the page's provider.
const RunSidebarAction = Command.make(
	'app/session-detail/RunSidebarAction',
	{ args: { run: opaque<() => void>() } },
	({ run }) =>
		Effect.sync(() => {
			run()
			return Component.noop
		}),
)

/**
 * The right sidebar panel on the session detail page: a collapsible panel hosting the header strip (host + hotkey legend)
 * and the sidebar widget (minimap / artifacts / fork selector).
 *
 * The page draws it inside the group's panel, with the panel's config `SESSION_SIDEBAR_PANEL_CONFIG` in the group's `panels`:
 *   ResizablePanel(h, group, { id: 'sidebar' }).children(SessionSidebarPanel(h, { props }))
 * React's panel also drew the controller registration as a sibling of the panel; it draws nothing and sits first in the
 * focus surface.
 */
export const SessionSidebarPanel = Html.component({
	name: 'SessionSidebarPanel',
	props: SessionSidebarPanelProps,
	model: SessionSidebarPanelModel,
	message: SessionSidebarPanelMessage,
	restore: false,
}).make({
	init: ($) => $.set({ initialCommitDone: false }).run(WaitForInitialCommit.make()),
	update: {
		CompletedInitialCommit: ($) => $.evolve({ initialCommitDone: true }),
		RequestedCollapse: ($) =>
			$.run(RunSidebarAction.make({ run: () => $.props.detail.artifactPanel.collapseSidebar() })),
		RequestedExpand: ($) =>
			$.run(RunSidebarAction.make({ run: () => $.props.detail.artifactPanel.expandSidebar() })),
	},
	subscriptions: ({ props, model }) => {
		const { detail, pendingFullscreenArtifactId } = props
		const artifactHost = deriveSessionArtifactHost({ ...detail, pendingFullscreenArtifactId })
		const isActive =
			model.initialCommitDone &&
			artifactHost.sidebarContent === 'widget' &&
			!!detail.artifactPanel.selectedArtifactId
		const fullscreen = artifactHost.presentation?.isFullscreen === true
		// This boundary provides no context and sits before the viewer's review-target boundary.
		return [
			isActive &&
				!fullscreen &&
				Subscription.make(
					'artifact-panel-scope',
					hotkeyScopeStream({ scope: HOTKEY_SCOPES.ARTIFACT_PANEL, componentName: 'SessionArtifactViewer' }),
				),
			isActive &&
				fullscreen &&
				Subscription.make(
					'artifact-fullscreen-scope',
					hotkeyScopeStream({
						scope: HOTKEY_SCOPES.ARTIFACT_FULLSCREEN,
						componentName: 'SessionArtifactViewer',
					}),
				),
		]
	},
	view: (h) => {
		const { detail, pendingFullscreenArtifactId, taskDiffReview, visibilityStore } = h.props
		return h.div
			.attrs({ [RIGHT_PANE_FOCUS_SURFACE_ATTRIBUTE]: 'sidebar', tabindex: '-1' })
			.class('flex h-full min-h-0 flex-col outline-none focus-visible:outline-none')
			.children(
				RightPaneControllerRegistration(h, {
					key: detail.artifactPanel.rightSidebarMode,
					props: {},
					onEmit: { RequestedExpand: () => SessionSidebarPanelMessage.RequestedExpand() },
				}),
				SidebarWidgetHeaderStrip(h, {
					slots: {
						content: [
							h.div.class('flex min-w-0 flex-1 justify-end text-sm').children(
								WiredSessionHostControl(h, {
									props: { sessionId: detail.sessionId, className: 'max-w-full' },
								}),
							),
							RightSidebarToggleButton(h, {
								props: { sidebarCollapsed: false },
								onEmit: {
									RequestedToggleSidebar: () => SessionSidebarPanelMessage.RequestedCollapse(),
								},
							}),
						],
					},
				}),
				h.div.class('min-h-0 flex-1').children(
					WiredSidebarWidget(h, {
						props: { pendingFullscreenArtifactId, detail, taskDiffReview, visibilityStore },
					}),
				),
			)
	},
})
