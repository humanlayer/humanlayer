import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { ArtifactFullscreenModal } from '@humanlayer/ui/components/artifact-fullscreen-modal.ui'
import { BypassPermissionsDialog } from '@humanlayer/ui/components/bypass-permissions-dialog.ui'
import { BypassPermissionsNudgeDialog } from '@humanlayer/ui/components/bypass-permissions-nudge-dialog.ui'
import { IterateConfirmDialog } from '@humanlayer/ui/components/iterate-confirm-dialog.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { ArtifactFullscreenPanel } from '@/components/ArtifactFullscreenPanel.ui'
import { DiffFullscreenReview } from '@/components/diffs/DiffFullscreenReview.ui'
import { InterruptConfirmDialog } from '@/components/InterruptConfirmDialog.ui'
import { LaunchDaemonModal } from '@/components/launch-daemon/LaunchDaemonModal.ui'
import { deriveSessionArtifactHost } from '@/components/session-detail/session-artifact-host'
import type { SessionDetailContextValue } from '@/components/session-detail/SessionDetailProvider.ui'
import { WiredToolResultModal } from '@/components/WiredToolResultModal.ui'
import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import type { TaskDiffReviewModel } from '@/hooks/diffs/useTaskDiffReviewModel.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

// What the React component read from `useSessionDetail()` and `useOptionalSessionDiff()`: both are React context values
// with no bridge key, so the parent reads them and passes them in. Every callback the context carries is called from a
// Command, with the value of the render that last drew the page.
export const SessionOverlaysProps = Schema.Struct({
	sessionDetail: opaque<SessionDetailContextValue>(),
	taskDiffReview: opaque<TaskDiffReviewModel | null>(),
	pendingFullscreenArtifactId: Schema.optional(Schema.String),
})

const SessionOverlaysMessage = UiSchema.TaggedEnum({
	ChangedConfirmBeforeInterrupting: { confirm: Schema.Boolean },
	RequestedCloseToolResult: {},
	RequestedOpenToolResultFile: { filePath: Schema.String },
	RequestedCloseBypassDialog: {},
	ConfirmedBypassDialog: {},
	RequestedCloseBypassNudge: {},
	ConfirmedBypassNudge: {},
	SilencedBypassNudge: {},
	RequestedCloseIterateDialog: {},
	ConfirmedIterateDialog: {},
	SilencedIterateDialog: {},
	RequestedCloseInterruptDialog: {},
	ConfirmedInterrupt: {},
	CancelledInterrupt: {},
	SilencedInterrupt: {},
	ChangedLaunchModalOpen: { open: Schema.Boolean },
	RequestedLaunchDaemon: {},
	RequestedResetLaunchDaemon: {},
	RequestedSelectArtifact: { id: Schema.String },
	RequestedArtifactViewMode: {
		mode: opaque<Parameters<SessionDetailContextValue['artifactPanel']['setViewMode']>[0]>(),
	},
	RequestedCloseArtifactPanel: {},
	ToggledArtifactModal: { open: Schema.Boolean },
})
const Msg = SessionOverlaysMessage

// Calls one of the context's callbacks. Some of them return a promise (`launch`); the React handlers did not wait for it.
const RunOverlayAction = Command.make(
	'app/sessionDetail/RunOverlayAction',
	{ args: { action: opaque<() => unknown>() } },
	({ action }) =>
		Effect.sync(() => {
			void action()
		}).pipe(Effect.as(Component.noop)),
)

// Written to the settings store, not to the context.
const SetConfirmBeforeInterrupting = Command.make(
	'app/sessionDetail/SetConfirmBeforeInterruptingSubAgents',
	{ args: { confirm: Schema.Boolean } },
	({ confirm }) =>
		Effect.sync(() => {
			useSettingsStore.getState().setConfirmBeforeInterruptingSubAgents(confirm)
		}).pipe(Effect.as(Component.noop)),
)

const scopeSubscription = (
	name: string,
	active: boolean,
	input: { readonly scope: (typeof HOTKEY_SCOPES)[keyof typeof HOTKEY_SCOPES]; readonly componentName: string },
) =>
	active &&
	Subscription.make(
		name,
		hotkeyScopeStream({ scope: input.scope, rootScopeDisabled: true, componentName: input.componentName }),
	)

/**
 * All modal and dialog overlays of the session detail page: the tool result modal, the bypass permissions dialogs (manual
 * and nudge), the iterate confirm, the interrupt confirm, the launch daemon modal and the fullscreen artifact viewer.
 * Draw it as `SessionOverlays(h, { props: { sessionDetail, taskDiffReview, pendingFullscreenArtifactId? } })`.
 *
 * React drew a fragment; a component draws one node, so the overlays sit in a `display: contents` box. Every overlay
 * but the open one draws nothing. The dialogs without a scope of their own (bypass, nudge, iterate, artifact modal)
 * hold their hotkey scope here, in a Subscription declared while they are open, as `HotkeyScopeBoundary` did.
 */
export const SessionOverlays = Html.component({
	name: 'SessionOverlays',
	props: SessionOverlaysProps,
	model: Schema.Struct({ confirmBeforeInterruptingSubAgents: Schema.Boolean }),
	message: SessionOverlaysMessage,
	restore: false,
}).make({
	init: () => ({
		confirmBeforeInterruptingSubAgents: useSettingsStore.getState().confirmBeforeInterruptingSubAgents,
	}),
	update: {
		ChangedConfirmBeforeInterrupting: ($, { confirm }) => $.evolve({ confirmBeforeInterruptingSubAgents: confirm }),
		RequestedCloseToolResult: ($) => $.run(RunOverlayAction.make({ action: $.props.sessionDetail.closeToolModal })),
		RequestedOpenToolResultFile: ($, { filePath }) =>
			$.run(RunOverlayAction.make({ action: () => $.props.sessionDetail.handleOpenFile(filePath) })),
		RequestedCloseBypassDialog: ($) =>
			$.run(
				RunOverlayAction.make({
					action: () => $.props.sessionDetail.permissionControls.setBypassDialogOpen(false),
				}),
			),
		ConfirmedBypassDialog: ($) =>
			$.run(
				RunOverlayAction.make({
					action: () => $.props.sessionDetail.permissionControls.handleBypassConfirm(null),
				}),
			),
		RequestedCloseBypassNudge: ($) =>
			$.run(
				RunOverlayAction.make({ action: () => $.props.sessionDetail.permissionControls.dismissBypassNudge() }),
			),
		ConfirmedBypassNudge: ($) =>
			$.run(
				RunOverlayAction.make({
					action: () => {
						const { permissionControls } = $.props.sessionDetail
						permissionControls.handleBypassConfirm(null)
						permissionControls.dismissBypassNudge()
					},
				}),
			),
		SilencedBypassNudge: ($) =>
			$.run(
				RunOverlayAction.make({
					action: () => $.props.sessionDetail.permissionControls.setBypassNudgeSilenced(true),
				}),
			),
		RequestedCloseIterateDialog: ($) =>
			$.run(
				RunOverlayAction.make({ action: () => $.props.sessionDetail.autoAdvance.setIterateDialogOpen(false) }),
			),
		ConfirmedIterateDialog: ($) =>
			$.run(RunOverlayAction.make({ action: () => $.props.sessionDetail.autoAdvance.handleIterateConfirm() })),
		SilencedIterateDialog: ($) =>
			$.run(
				RunOverlayAction.make({
					action: () => $.props.sessionDetail.autoAdvance.setIterateDialogSilenced(true),
				}),
			),
		RequestedCloseInterruptDialog: ($) =>
			$.run(RunOverlayAction.make({ action: $.props.sessionDetail.closeInterruptDialog })),
		ConfirmedInterrupt: ($) =>
			$.run(RunOverlayAction.make({ action: () => $.props.sessionDetail.sendControls.handleInterruptConfirm() })),
		CancelledInterrupt: ($) =>
			$.run(RunOverlayAction.make({ action: () => $.props.sessionDetail.sendControls.handleInterruptCancel() })),
		// `onSilencedChange(true)` was `setConfirmBeforeInterruptingSubAgents(!true)`.
		SilencedInterrupt: ($) => $.run(SetConfirmBeforeInterrupting.make({ confirm: false })),
		ChangedLaunchModalOpen: ($, { open }) =>
			$.run(
				RunOverlayAction.make({
					action: () => {
						const { host } = $.props.sessionDetail
						host.setLaunchModalOpen(open)
						if (!open) {
							host.launchDaemon.reset()
						}
					},
				}),
			),
		RequestedLaunchDaemon: ($) =>
			$.run(RunOverlayAction.make({ action: () => $.props.sessionDetail.host.launchDaemon.launch() })),
		RequestedResetLaunchDaemon: ($) =>
			$.run(RunOverlayAction.make({ action: () => $.props.sessionDetail.host.launchDaemon.reset() })),
		RequestedSelectArtifact: ($, { id }) =>
			$.run(RunOverlayAction.make({ action: () => $.props.sessionDetail.artifactPanel.handleArtifactClick(id) })),
		RequestedArtifactViewMode: ($, { mode }) =>
			$.run(RunOverlayAction.make({ action: () => $.props.sessionDetail.artifactPanel.setViewMode(mode) })),
		RequestedCloseArtifactPanel: ($) =>
			$.run(RunOverlayAction.make({ action: $.props.sessionDetail.artifactPanel.closeFullscreen })),
		ToggledArtifactModal: ($, { open }) =>
			$.run(
				RunOverlayAction.make({
					action: () => $.props.sessionDetail.artifactPanel.setFullscreenModalOpen(open),
				}),
			),
	},
	subscriptions: ({ props }) => {
		const { permissionControls, autoAdvance, artifactPanel } = props.sessionDetail
		const { selectedArtifact } = artifactPanel
		return [
			Subscription.make(
				'confirm-before-interrupting',
				zustandStream(useSettingsStore, (state) => state.confirmBeforeInterruptingSubAgents).pipe(
					Stream.map((confirm) => Msg.ChangedConfirmBeforeInterrupting({ confirm })),
				),
			),
			scopeSubscription('bypass-scope', permissionControls.bypassDialogOpen, {
				scope: HOTKEY_SCOPES.BYPASS_PERMISSIONS_DIALOG,
				componentName: 'BypassPermissionsDialog',
			}),
			scopeSubscription('bypass-nudge-scope', permissionControls.bypassNudgeOpen, {
				scope: HOTKEY_SCOPES.BYPASS_PERMISSIONS_NUDGE_DIALOG,
				componentName: 'BypassPermissionsNudgeDialog',
			}),
			scopeSubscription('iterate-scope', autoAdvance.iterateDialogOpen, {
				scope: HOTKEY_SCOPES.ITERATE_CONFIRM_DIALOG,
				componentName: 'IterateConfirmDialog',
			}),
			scopeSubscription(
				'artifact-modal-scope',
				artifactPanel.isFullscreenModalOpen && !!selectedArtifact && !!artifactPanel.selectedArtifactImageUrl,
				{ scope: HOTKEY_SCOPES.ARTIFACT_FULLSCREEN, componentName: 'ArtifactFullscreenModal' },
			),
		]
	},
	view: (h, model) => {
		const { sessionDetail, taskDiffReview, pendingFullscreenArtifactId } = h.props
		const {
			session,
			conversation,
			modalEvent,
			modalResult,
			pendingInterruptIntent,
			permissionControls,
			autoAdvance,
			host,
			artifactPanel,
		} = sessionDetail
		const artifactHost = deriveSessionArtifactHost({ ...sessionDetail, pendingFullscreenArtifactId })
		const { launchDaemon } = host
		const { selectedArtifact, selectedArtifactId } = artifactPanel
		const selectedArtifactImageUrl = artifactPanel.selectedArtifactImageUrl

		return h.div.class('contents').children(
			// Tool Result Modal - nested scope with rootScopeDisabled
			WiredToolResultModal(h, {
				props: {
					toolCall: modalEvent,
					toolResult: modalResult,
					workingDir: session.working_directory,
					canOpenFile: true,
				},
				onEmit: {
					RequestedClose: () => Msg.RequestedCloseToolResult(),
					RequestedOpenFile: ({ filePath }) => Msg.RequestedOpenToolResultFile({ filePath }),
				},
			}),

			// Bypass Permissions Dialog (manual via ⌥+Y)
			BypassPermissionsDialog(h, {
				props: {
					open: permissionControls.bypassDialogOpen,
					hotkeyScope: HOTKEY_SCOPES.BYPASS_PERMISSIONS_DIALOG,
				},
				onEmit: {
					Confirmed: () => Msg.ConfirmedBypassDialog(),
					RequestedClose: () => Msg.RequestedCloseBypassDialog(),
				},
			}),

			// Bypass Permissions Nudge Dialog (auto-triggered after N approvals)
			BypassPermissionsNudgeDialog(h, {
				props: {
					open: permissionControls.bypassNudgeOpen,
					hotkeyScope: HOTKEY_SCOPES.BYPASS_PERMISSIONS_NUDGE_DIALOG,
				},
				onEmit: {
					Confirmed: () => Msg.ConfirmedBypassNudge(),
					RequestedClose: () => Msg.RequestedCloseBypassNudge(),
					Silenced: () => Msg.SilencedBypassNudge(),
				},
			}),

			// Iterate Confirm Dialog
			IterateConfirmDialog(h, {
				props: {
					open: autoAdvance.iterateDialogOpen,
					silenced: autoAdvance.iterateDialogSilenced ?? false,
					hotkeyScope: HOTKEY_SCOPES.ITERATE_CONFIRM_DIALOG,
				},
				onEmit: {
					RequestedSilence: () => Msg.SilencedIterateDialog(),
					Confirmed: () => Msg.ConfirmedIterateDialog(),
					RequestedClose: () => Msg.RequestedCloseIterateDialog(),
				},
			}),

			// Interrupt Confirm Dialog
			InterruptConfirmDialog(h, {
				props: {
					open: pendingInterruptIntent !== null,
					runningSubAgents: conversation.runningSubAgents,
					silenced: !model.confirmBeforeInterruptingSubAgents,
				},
				onEmit: {
					RequestedSilence: () => Msg.SilencedInterrupt(),
					Confirmed: () => Msg.ConfirmedInterrupt(),
					Cancelled: () => Msg.CancelledInterrupt(),
					RequestedClose: () => Msg.RequestedCloseInterruptDialog(),
				},
			}),

			LaunchDaemonModal(h, {
				props: {
					open: host.launchModalOpen,
					state: launchDaemon.state,
					canLaunch: launchDaemon.canLaunch,
					isRunning: launchDaemon.isRunning,
				},
				onEmit: {
					ChangedOpen: ({ open }) => Msg.ChangedLaunchModalOpen({ open }),
					Launched: () => Msg.RequestedLaunchDaemon(),
					Reset: () => Msg.RequestedResetLaunchDaemon(),
				},
			}),

			// Only a rendered persistent owner replaces the overlay; fork mode still needs the fallback.
			!artifactHost.presentation &&
				artifactPanel.isArtifactFullscreen &&
				selectedArtifactId &&
				selectedArtifact?.task_id &&
				ArtifactFullscreenPanel(h, {
					key: selectedArtifactId,
					props: {
						artifactId: selectedArtifactId,
						taskId: selectedArtifact.task_id,
						resourceOwnerUserId: selectedArtifact.resource_owner_user_id,
						artifact: selectedArtifact,
						artifacts: artifactPanel.sessionArtifacts,
						imageUrl: selectedArtifactImageUrl,
						viewMode: artifactPanel.effectiveViewMode,
					},
					onEmit: {
						RequestedViewMode: ({ mode }) => Msg.RequestedArtifactViewMode({ mode }),
						RequestedSelectArtifact: ({ id }) => Msg.RequestedSelectArtifact({ id }),
						RequestedClose: () => Msg.RequestedCloseArtifactPanel(),
					},
				}),

			// Content-only fullscreen modal for previewable artifacts (image / HTML / PDF)
			artifactPanel.isFullscreenModalOpen &&
				selectedArtifact &&
				selectedArtifactImageUrl &&
				ArtifactFullscreenModal(h, {
					open: true,
					onOpenChange: (open) => Msg.ToggledArtifactModal({ open }),
					fileName: selectedArtifact.file_name ?? '',
					url: selectedArtifactImageUrl,
					iframeRenderKey: selectedArtifact.last_updated_at?.toString(),
					htmlSandbox: 'allow-scripts allow-popups allow-popups-to-escape-sandbox',
				}),

			taskDiffReview?.activePresentation === 'fullscreen' &&
				DiffFullscreenReview(h, {
					props: { model: taskDiffReview, deliveryTarget: { kind: 'session', sessionId: session.id } },
				}),
		)
	},
})
