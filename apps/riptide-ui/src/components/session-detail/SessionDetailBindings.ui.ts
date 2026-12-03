import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import type { DiffStyle } from '@humanlayer/ui/components/diff-style-provider.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import {
	conversationNavigationHotkeyStream,
	type ConversationNavigationController,
	runConversationNavigationAction,
} from '@/components/conversation-stream/hooks/useConversationNavigation.ui'
import { searchParamStream } from '@/effect-ui/router.ui'
import { editableFocusStream } from '@/hooks/hotkeys/editable-focus.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import {
	archiveAdoptionHotkeyStream,
	archiveBindingStream,
	archiveFallbackEnabled,
	archiveHotkeyStream,
	readArchiveBinding,
	showArchiveAdoptionToastEffect,
} from '@/hooks/hotkeys/useArchiveHotkey.ui'
import {
	sessionArtifactPanelCloseHotkeyEnabled,
	sessionArtifactPanelCloseHotkeyStream,
	sessionArtifactRestoreHotkeyEnabled,
	sessionArtifactRestoreHotkeyStream,
} from '@/hooks/session-detail/useSessionArtifactPanelHotkeys.ui'
import {
	sessionForkHotkeysEnabled,
	sessionForkHotkeyStream,
	sessionForkToggleOf,
} from '@/hooks/session-detail/useSessionForkHotkeys.ui'
import { useApprovalStore } from '@/hooks/stores/approvalStore'
import type { CommandPaletteAction } from '@/hooks/stores/commandPaletteStore'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { type SessionUiStore, SessionUiStoreSchema } from '@/hooks/stores/sessionUiStore.ui'
import type { ArchiveKeybinding } from '@/hooks/stores/settingsStore'
import { commandPaletteSelectionStream } from '@/hooks/useCommandPaletteAction.ui'
import { keybindingDisplaysStream, readKeybindingDisplays } from '@/hooks/useKeybindingDisplays.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import {
	selectedArtifactCommentActions,
	sendAll,
	sendAllAndResolve,
} from '@/hooks/useSelectedArtifactCommentActions.ui'
import {
	selectedArtifactCommentRowsStream,
	selectedArtifactComments,
	selectedArtifactFilenameStream,
	selectedArtifactIdStream,
} from '@/hooks/useSelectedArtifactComments.ui'
import {
	diffStyleStream,
	type PaletteIcon,
	readDiffStyle,
	SEND_ALL_COMMENTS_AND_RESOLVE_ID,
	SEND_ALL_COMMENTS_ID,
	type SessionPaletteAction,
	sessionCommandPaletteActions,
} from '@/hooks/useSessionCommandPaletteActions.ui'
import {
	sessionArchiveHotkeyEnabled,
	sessionArchiveHotkeyOptions,
	type SessionHotkeyContext,
	type SessionHotkeyPress,
	type SessionHotkeyState,
	sessionHotkeyEffect,
	sessionHotkeySubscriptions,
} from '@/hooks/useSessionHotkeys.ui'
import type { KeybindingDisplays } from '@/hotkeysCatalog'

import type { SessionDetailBindingState } from './SessionDetailProvider.ui'

// What a binding does when its key (or palette entry) is chosen: any Effect, run as a Command that reports nothing.
const RunBinding = Command.make(
	'app/session-detail/RunBinding',
	{ args: { effect: opaque<Effect.Effect<void>>() } },
	({ effect }) => effect.pipe(Effect.as(Component.noop)),
)

const CALL = (handler: () => unknown): Effect.Effect<void> =>
	Effect.sync(() => {
		handler()
	})

const NAVIGATION_SCOPES = [HOTKEY_SCOPES.SESSION_DETAIL, HOTKEY_SCOPES.ARTIFACT_PANEL]

const ConversationNavigationActionSchema = Schema.Literals([
	'focusNext',
	'focusPrevious',
	'collapse',
	'expand',
	'inspect',
	'jumpToUser',
	'openFile',
	'jumpToBottom',
	'jumpToTop',
])

const SessionKeyboardBindingsMessage = UiSchema.TaggedEnum({
	ChangedStoredEditorFocus: { focused: Schema.Boolean },
	ChangedEditableFocus: { focused: Schema.Boolean },
	ChangedArtifactPaneOwnsNavigation: { owns: Schema.Boolean },
	ChangedDenying: { isDenying: Schema.Boolean },
	ChangedFrom: { from: Schema.NullOr(Schema.String) },
	ChangedArchiveBinding: { binding: opaque<ArchiveKeybinding>() },
	PressedSessionHotkey: { press: opaque<SessionHotkeyPress>() },
	PressedConversationNavigationKey: { action: ConversationNavigationActionSchema },
	PressedArtifactRestore: {},
	PressedArtifactPanelClose: {},
	PressedForkToggle: {},
	PressedArchive: {},
	PressedArchiveFallback: {},
})

const hotkeyContextOf = (
	state: SessionDetailBindingState,
	input: { readonly from: string | null; readonly isEditorFocused: boolean; readonly sessionUiStore: SessionUiStore },
): SessionHotkeyContext => {
	const { artifactPanel, nextStep, permissionControls, autoAdvance, sendControls, continueEditorRef } = state
	return {
		session: state.session,
		events: state.conversation.events,
		from: input.from ?? undefined,
		isEditorFocused: input.isEditorFocused,
		isColocated: state.host.isColocated,
		canManageSession: state.canManageSession,
		editor: {
			focus: () => continueEditorRef.current?.focus(),
			blur: () => continueEditorRef.current?.blur(),
		},
		selectedArtifact: artifactPanel.selectedArtifact,
		oldestPendingApprovalEventId: nextStep.oldestPendingApprovalEventId,
		oldestPendingApprovalInViewport: nextStep.oldestPendingApprovalInViewport,
		siblingSessionId: nextStep.siblingSessionId,
		lastNextStepEventId: nextStep.lastNextStepEventId,
		lastNextStepEventInViewport: nextStep.lastNextStepEventInViewport,
		lastNextStepSuggestion: nextStep.lastNextStepSuggestion,
		setFocusedEventId: state.setFocusedEventId,
		scrollToPendingApprovalEvent: nextStep.scrollToPendingApprovalEvent,
		scrollToNextStepEvent: nextStep.scrollToNextStepEvent,
		handleNavigateToSibling: nextStep.handleNavigateToSibling,
		handleRowProceedToNextStep: nextStep.handleRowProceedToNextStep,
		handleBypassPermissions: permissionControls.handleBypassPermissions,
		handleAutoAcceptToggle: permissionControls.handleAutoAcceptToggle,
		handleAutoAdvanceToggle: autoAdvance.handleAutoAdvanceToggle,
		handleIterateInNewSession: autoAdvance.handleIterateInNewSession,
		handleInterrupt: sendControls.handleInterrupt,
		handleArtifactPanelClose: artifactPanel.handleArtifactPanelClose,
		openFullscreenModal: artifactPanel.openFullscreenModal,
		toggleFullscreen: artifactPanel.toggleFullscreen,
		toggleTaskTerminal: () => input.sessionUiStore.getState().toggleTaskTerminal(),
	}
}

const hotkeyStateOf = (
	state: SessionDetailBindingState,
	input: { readonly isEditorFocused: boolean; readonly isDenying: boolean },
): SessionHotkeyState => ({
	session: state.session,
	canResolveApproval: state.canResolveApproval,
	canManageSession: state.canManageSession,
	canSendPrompt: state.canSendPromptToHost,
	isModalOpen: state.isModalOpen,
	isEditorFocused: input.isEditorFocused,
	isReadyForInput: state.isReadyForInput,
	isColocated: state.host.isColocated,
	isDenying: input.isDenying,
	bypassDialogOpen: state.permissionControls.bypassDialogOpen,
	isAutoAdvanceEnabled: state.autoAdvance.isAutoAdvanceEnabled,
	showAutoAdvance: state.autoAdvance.autoAdvanceConfig.show,
	hasIterateSlashCommand: !!state.autoAdvance.iterateSlashCommand,
	hasSelectedArtifact: !!state.artifactPanel.selectedArtifactId,
})

/**
 * Registry and keyboard-only focus subscriptions: the session detail page's hotkeys. Draws nothing. Draw it as
 * `SessionKeyboardBindings(h, { props: { state, navigation, sessionUiStore } })` AFTER the page content, so descendant
 * Escape handlers register first (the order the React siblings had). `sessionUiStore` is the session view's store.
 */
export const SessionKeyboardBindings = Html.component({
	name: 'SessionKeyboardBindings',
	props: Schema.Struct({
		state: opaque<SessionDetailBindingState>(),
		navigation: opaque<ConversationNavigationController>(),
		sessionUiStore: SessionUiStoreSchema,
	}),
	model: Schema.Struct({
		storedEditorFocused: Schema.Boolean,
		editableFocused: Schema.Boolean,
		artifactPaneOwnsNavigation: Schema.Boolean,
		isDenying: Schema.Boolean,
		from: Schema.NullOr(Schema.String),
		archiveBinding: opaque<ArchiveKeybinding>(),
	}),
	message: SessionKeyboardBindingsMessage,
	restore: false,
}).make({
	init: () => ({
		storedEditorFocused: useFocusStore.getState().isEditorFocused,
		editableFocused: false,
		artifactPaneOwnsNavigation: useFocusStore.getState().focusedArea === 'RIGHT_PANE',
		isDenying: useApprovalStore.getState().denyingApproval !== null,
		from: null,
		archiveBinding: readArchiveBinding(),
	}),
	update: {
		ChangedStoredEditorFocus: ($, { focused }) => $.evolve({ storedEditorFocused: focused }),
		ChangedEditableFocus: ($, { focused }) => $.evolve({ editableFocused: focused }),
		ChangedArtifactPaneOwnsNavigation: ($, { owns }) => $.evolve({ artifactPaneOwnsNavigation: owns }),
		ChangedDenying: ($, { isDenying }) => $.evolve({ isDenying }),
		ChangedFrom: ($, { from }) => $.evolve({ from }),
		ChangedArchiveBinding: ($, { binding }) => $.evolve({ archiveBinding: binding }),
		PressedSessionHotkey: ($, { press }) => {
			const { state, sessionUiStore } = $.props
			// The owner's own state: the model selector toggles, the task assignment dialog opens.
			if (press.name === 'model-selector') {
				return $.run(
					RunBinding.make({
						effect: CALL(() => sessionUiStore.getState().setModelSelectorOpen((previous) => !previous)),
					}),
				)
			}
			if (press.name === 'task-assignment') {
				return $.run(RunBinding.make({ effect: CALL(() => state.archiveTask.setIsTaskAssignmentOpen(true)) }))
			}
			const context = hotkeyContextOf(state, {
				from: $.model.from,
				isEditorFocused: $.model.storedEditorFocused || $.model.editableFocused,
				sessionUiStore,
			})
			return $.run(RunBinding.make({ effect: sessionHotkeyEffect(press, context) }))
		},
		PressedConversationNavigationKey: ($, { action }) =>
			$.run(
				RunBinding.make({
					effect: runConversationNavigationAction($.props.navigation, action),
				}),
			),
		PressedArtifactRestore: ($) =>
			$.run(RunBinding.make({ effect: CALL($.props.state.artifactPanel.handleRestoreSelectedArtifact) })),
		PressedArtifactPanelClose: ($) =>
			$.run(RunBinding.make({ effect: CALL($.props.state.artifactPanel.handleArtifactPanelClose) })),
		PressedForkToggle: ($) => {
			const { fork } = $.props.state
			return $.run(
				RunBinding.make({
					effect: CALL(
						sessionForkToggleOf(fork.isForkMode) === 'cancel'
							? fork.handleForkCancel
							: fork.handleEnterForkMode,
					),
				}),
			)
		},
		PressedArchive: ($) => $.run(RunBinding.make({ effect: CALL($.props.state.archiveTask.handleToggleArchive) })),
		PressedArchiveFallback: ($) => $.run(RunBinding.make({ effect: showArchiveAdoptionToastEffect })),
	},
	subscriptions: ({ props, model }) => {
		const { state } = props
		const isEditorFocused = model.storedEditorFocused || model.editableFocused
		const { isModalOpen, canManageSession, artifactPanel, fork } = state
		const hotkeyState = hotkeyStateOf(state, { isEditorFocused, isDenying: model.isDenying })
		const navigationDisabled = isModalOpen || model.storedEditorFocused || model.artifactPaneOwnsNavigation
		const archiveEnabled = sessionArchiveHotkeyEnabled(hotkeyState)
		const binding = model.archiveBinding
		return [
			Subscription.make(
				'stored-editor-focus',
				zustandStream(useFocusStore, (store) => store.isEditorFocused).pipe(
					Stream.map((focused) => SessionKeyboardBindingsMessage.ChangedStoredEditorFocus({ focused })),
				),
			),
			Subscription.make(
				'editable-focus',
				editableFocusStream().pipe(
					Stream.map((focused) => SessionKeyboardBindingsMessage.ChangedEditableFocus({ focused })),
				),
			),
			Subscription.make(
				'artifact-pane-owns-navigation',
				zustandStream(useFocusStore, (store) => store.focusedArea === 'RIGHT_PANE').pipe(
					Stream.map((owns) => SessionKeyboardBindingsMessage.ChangedArtifactPaneOwnsNavigation({ owns })),
				),
			),
			Subscription.make(
				'denying',
				zustandStream(useApprovalStore, (store) => store.denyingApproval !== null).pipe(
					Stream.map((isDenying) => SessionKeyboardBindingsMessage.ChangedDenying({ isDenying })),
				),
			),
			Subscription.make(
				'from',
				searchParamStream('from').pipe(
					Stream.map((from) => (typeof from === 'string' ? from : null)),
					Stream.changes,
					Stream.map((from) => SessionKeyboardBindingsMessage.ChangedFrom({ from })),
				),
			),
			Subscription.make(
				'archive-binding',
				archiveBindingStream().pipe(
					Stream.map((next) => SessionKeyboardBindingsMessage.ChangedArchiveBinding({ binding: next })),
				),
			),
			sessionArtifactRestoreHotkeyEnabled({
				selectedArtifactId: artifactPanel.selectedArtifactId,
				selectedArtifactIsDeleted: artifactPanel.selectedArtifact?.is_deleted,
				isModalOpen,
			}) &&
				Subscription.make(
					'artifact-restore-hotkey',
					sessionArtifactRestoreHotkeyStream().pipe(
						Stream.map(() => SessionKeyboardBindingsMessage.PressedArtifactRestore()),
					),
				),
			sessionArtifactPanelCloseHotkeyEnabled({
				selectedArtifactId: artifactPanel.selectedArtifactId,
				isModalOpen,
			}) &&
				Subscription.make(
					'artifact-close-hotkey',
					sessionArtifactPanelCloseHotkeyStream().pipe(
						Stream.map(() => SessionKeyboardBindingsMessage.PressedArtifactPanelClose()),
					),
				),
			!navigationDisabled &&
				Subscription.make('conversation-navigation-hotkeys', [NAVIGATION_SCOPES.join(',')], () =>
					conversationNavigationHotkeyStream({ scopes: NAVIGATION_SCOPES }).pipe(
						Stream.map((action) =>
							SessionKeyboardBindingsMessage.PressedConversationNavigationKey({ action }),
						),
					),
				),
			sessionForkHotkeysEnabled({
				canManageSession,
				isModalOpen,
				isForkMode: fork.isForkMode,
				userMessageCount: fork.userMessageCount,
			}) &&
				Subscription.make(
					'session-fork-hotkeys',
					sessionForkHotkeyStream().pipe(
						Stream.map(() => SessionKeyboardBindingsMessage.PressedForkToggle()),
					),
				),
			...sessionHotkeySubscriptions(hotkeyState, (press) =>
				SessionKeyboardBindingsMessage.PressedSessionHotkey({ press }),
			),
			// Archive session hotkey (settings-selected binding) - only when editor is NOT focused
			archiveEnabled &&
				Subscription.make('archive-hotkey', [binding], () =>
					archiveHotkeyStream(binding, sessionArchiveHotkeyOptions).pipe(
						Stream.map(() => SessionKeyboardBindingsMessage.PressedArchive()),
					),
				),
			archiveFallbackEnabled(binding, archiveEnabled) &&
				Subscription.make(
					'archive-adoption-hotkey',
					archiveAdoptionHotkeyStream(sessionArchiveHotkeyOptions).pipe(
						Stream.map(() => SessionKeyboardBindingsMessage.PressedArchiveFallback()),
					),
				),
		]
	},
	view: (h) => h.text(''),
})

type PaletteIconComponent = CommandPaletteAction['icon']

const SessionPaletteBindingsMessage = UiSchema.TaggedEnum({
	ChangedKeybindingDisplays: { displays: opaque<KeybindingDisplays>() },
	ChangedDiffStyle: { diffStyle: opaque<DiffStyle>() },
	ChangedSelectedArtifactId: { artifactId: Schema.NullOr(Schema.String) },
	ChangedArtifactFilename: { filename: Schema.NullOr(Schema.String) },
	ChangedArtifactCommentRows: { rows: opaque<ReadonlyArray<ArtifactComment>>() },
	ChangedOrgMembers: { members: opaque<OrgMembersState>() },
	SelectedPaletteAction: { id: Schema.String },
})

const NO_ROWS: ReadonlyArray<ArtifactComment> = []

const shortcutKeyOf = (shortcut: SessionPaletteAction['action']['shortcut']): string =>
	typeof shortcut === 'string' ? shortcut : JSON.stringify(shortcut ?? null)

/**
 * The session detail page's command palette actions: registered while the Subscription is declared and `action.enabled`
 * is not `false`, and re-registered when the label or shortcut changes. Draws nothing.
 * Draw it as `SessionPaletteBindings(h, { props: { state, sessionUiStore, paletteIcon? } })`. The palette's `icon` is a
 * React component until the palette is ported: `paletteIcon` turns each action's icon data into one.
 */
export const SessionPaletteBindings = Html.component({
	name: 'SessionPaletteBindings',
	props: Schema.Struct({
		state: opaque<SessionDetailBindingState>(),
		sessionUiStore: SessionUiStoreSchema,
		paletteIcon: Schema.optional(opaque<(icon: PaletteIcon) => PaletteIconComponent>()),
	}),
	model: Schema.Struct({
		keybindingDisplays: opaque<KeybindingDisplays>(),
		diffStyle: opaque<DiffStyle>(),
		selectedArtifactId: Schema.NullOr(Schema.String),
		artifactFilename: Schema.NullOr(Schema.String),
		commentRows: opaque<ReadonlyArray<ArtifactComment>>(),
		orgMembers: opaque<OrgMembersState>(),
	}),
	message: SessionPaletteBindingsMessage,
	restore: false,
}).make({
	init: () => ({
		keybindingDisplays: readKeybindingDisplays(),
		diffStyle: readDiffStyle(),
		selectedArtifactId: null,
		artifactFilename: null,
		commentRows: NO_ROWS,
		orgMembers: { membersMap: new Map(), isLoading: true },
	}),
	update: {
		ChangedKeybindingDisplays: ($, { displays }) => $.evolve({ keybindingDisplays: displays }),
		ChangedDiffStyle: ($, { diffStyle }) => $.evolve({ diffStyle }),
		ChangedSelectedArtifactId: ($, { artifactId }) => $.evolve({ selectedArtifactId: artifactId }),
		ChangedArtifactFilename: ($, { filename }) => $.evolve({ artifactFilename: filename }),
		ChangedArtifactCommentRows: ($, { rows }) => $.evolve({ commentRows: rows }),
		ChangedOrgMembers: ($, { members }) => $.evolve({ orgMembers: members }),
		SelectedPaletteAction: ($, { id }) => {
			const { actions, comments } = paletteOf($.props.state, $.props.sessionUiStore, $.model)
			if (id === SEND_ALL_COMMENTS_ID) {
				return $.run(RunBinding.make({ effect: sendAll(comments) }))
			}
			if (id === SEND_ALL_COMMENTS_AND_RESOLVE_ID) {
				return $.run(RunBinding.make({ effect: sendAllAndResolve(comments) }))
			}
			const selected = actions.find((entry) => entry.action.id === id)
			return selected === undefined ? $.model : $.run(RunBinding.make({ effect: CALL(selected.action.onSelect) }))
		},
	},
	subscriptions: ({ props, model }) => {
		const { actions } = paletteOf(props.state, props.sessionUiStore, model)
		return [
			Subscription.make(
				'keybinding-displays',
				keybindingDisplaysStream().pipe(
					Stream.map((displays) => SessionPaletteBindingsMessage.ChangedKeybindingDisplays({ displays })),
				),
			),
			Subscription.make(
				'diff-style',
				diffStyleStream().pipe(
					Stream.map((diffStyle) => SessionPaletteBindingsMessage.ChangedDiffStyle({ diffStyle })),
				),
			),
			Subscription.make(
				'selected-artifact-id',
				selectedArtifactIdStream().pipe(
					Stream.map((artifactId) => SessionPaletteBindingsMessage.ChangedSelectedArtifactId({ artifactId })),
				),
			),
			Subscription.make('selected-artifact-filename', [model.selectedArtifactId], ([artifactId]) =>
				selectedArtifactFilenameStream(artifactId).pipe(
					Stream.map((filename) => SessionPaletteBindingsMessage.ChangedArtifactFilename({ filename })),
				),
			),
			Subscription.make('selected-artifact-comments', [model.selectedArtifactId], ([artifactId]) =>
				selectedArtifactCommentRowsStream(artifactId).pipe(
					Stream.map((rows) => SessionPaletteBindingsMessage.ChangedArtifactCommentRows({ rows })),
				),
			),
			Subscription.make(
				'org-members',
				orgMembersStream().pipe(
					Stream.map((members) => SessionPaletteBindingsMessage.ChangedOrgMembers({ members })),
				),
			),
			...actions
				.filter((entry) => entry.action.enabled !== false)
				.map(({ action, icon }) =>
					Subscription.make(
						`palette-action:${action.id}`,
						[action.label, shortcutKeyOf(action.shortcut)],
						() =>
							commandPaletteSelectionStream(
								{
									id: action.id,
									label: action.label,
									shortcut: action.shortcut,
									icon: props.paletteIcon?.(icon),
								},
								() => SessionPaletteBindingsMessage.SelectedPaletteAction({ id: action.id }),
							),
					),
				),
		]
	},
	view: (h) => h.text(''),
})

// The actions the hooks registered, from the page's state and what the Subscriptions delivered.
function paletteOf(
	state: SessionDetailBindingState,
	sessionUiStore: SessionUiStore,
	model: {
		readonly keybindingDisplays: KeybindingDisplays
		readonly diffStyle: DiffStyle
		readonly selectedArtifactId: string | null
		readonly artifactFilename: string | null
		readonly commentRows: ReadonlyArray<ArtifactComment>
		readonly orgMembers: OrgMembersState
	},
) {
	const comments = {
		comments: selectedArtifactComments({
			selectedArtifactId: model.selectedArtifactId,
			artifactFilename: model.artifactFilename,
			rows: model.commentRows,
		}),
		membersMap: model.orgMembers.membersMap,
	}
	const actions = sessionCommandPaletteActions({
		session: state.session,
		canManageSession: state.canManageSession,
		canSendPrompt: state.canSendPromptToHost,
		isReadyForInput: state.isReadyForInput,
		isColocated: state.host.isColocated,
		keybindingDisplays: model.keybindingDisplays,
		diffStyle: model.diffStyle,
		commentDeliveryOwner: state.selectedArtifactViewerMode.commentDeliveryOwner,
		canSendAllComments: selectedArtifactCommentActions(comments).canSendAll,
		// The two comment actions run `sendAll` / `sendAllAndResolve` as Effects in `SelectedPaletteAction`.
		sendAllComments: () => undefined,
		sendAllCommentsAndResolve: () => undefined,
		toggleTaskTerminal: () => sessionUiStore.getState().toggleTaskTerminal(),
		onArchiveSession: state.archiveTask.handleToggleArchive,
		onOpenTaskAssignment: () => state.archiveTask.setIsTaskAssignmentOpen(true),
		onToggleModelSelector: () => sessionUiStore.getState().setModelSelectorOpen((previous) => !previous),
		onOpenMultiplayerPrompting: () => state.setIsMultiplayerPromptingOpen(true),
		handleBypassPermissions: state.permissionControls.handleBypassPermissions,
		handleAutoAcceptToggle: state.permissionControls.handleAutoAcceptToggle,
		handleInterrupt: state.sendControls.handleInterrupt,
		autoAdvance: state.autoAdvance,
		fork: state.fork,
		nextStep: state.nextStep,
	})
	return { actions, comments }
}
