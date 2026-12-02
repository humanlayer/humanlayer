import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { matchCodelayerAuthError } from '@humanlayer/ai/config'
import { type CodingAgent, isLaunchableCodingAgent } from '@humanlayer/schemas/coding-agent'
import type { SessionErrorReason } from '@humanlayer/schemas/effect/session/session-error-reason'
import type { ClaudeUsageLimits } from '@humanlayer/schemas/zod/host/usage-limits'
import { AttachFileButton } from '@humanlayer/ui/components/action-buttons/attach-file-button.ui'
import { InterruptAndSendButton } from '@humanlayer/ui/components/action-buttons/interrupt-and-send-button.ui'
import { InterruptButton } from '@humanlayer/ui/components/action-buttons/interrupt-button.ui'
import { IterateInNewSessionButton } from '@humanlayer/ui/components/action-buttons/iterate-in-new-session-button.ui'
import { QueueSplitButton } from '@humanlayer/ui/components/action-buttons/queue-split-button.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Checkbox } from '@humanlayer/ui/components/checkbox.ui'
import { getCodingAgentLabel } from '@humanlayer/ui/components/coding-agent-badge.ui'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import { EffortSelector, StopTriggerKeyPropagation } from '@humanlayer/ui/components/effort-selector.ui'
import { FastModeToggle } from '@humanlayer/ui/components/fast-mode-toggle.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import type {
	RichTextEditorBinding,
	RichTextEditorRef,
	SlashCommand,
} from '@humanlayer/ui/components/rich-text-editor.ui'
import { RichTextEditor } from '@humanlayer/ui/components/rich-text-editor.ui'
import { SessionActionButtons } from '@humanlayer/ui/components/session-action-buttons.ui'
import { Tooltip, TooltipContent, TooltipDivTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { MODEL_OPTIONS, type ModelOption } from '@humanlayer/ui/constants/models'
import type { PermissionsMode, PermissionsModeNoBypass } from '@humanlayer/ui/constants/permission-modes'
import type { ProviderOption } from '@humanlayer/ui/constants/providers'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { dragCarriesFiles, readDroppedFiles } from '@humanlayer/ui/lib/dropped-files'
import { cn } from '@humanlayer/ui/lib/utils'
import { eq } from '@tanstack/db'
import type { Content, Editor } from '@tiptap/core'
import { Clock, Effect, Queue, Schema, Stream } from 'effect'
import { ArrowLeftRight, ArrowRight, LoaderCircle, MessageCircleX, OctagonX, Pencil, Send, Split } from 'lucide'
import type { RefObject } from 'react'
import { uuidv7 } from 'uuidv7'
import type * as Y from 'yjs'

import { artifactCommentDeliveryTraySlotId } from '@/components/comment-delivery/tray-slot'
import { diffFeedbackDeliveryTraySlotId } from '@/components/diffs/delivery/tray-slot'
import { HarnessHandoffDialog } from '@/components/session-detail/HarnessHandoffDialog.ui'
import {
	MultiplayerPromptingControl,
	MultiplayerPromptingControlDialog,
} from '@/components/session-detail/MultiplayerPromptingControl.ui'
import type { SessionDetailContextValue } from '@/components/session-detail/SessionDetailProvider.ui'
import { SETTINGS_SECTION_PATHS } from '@/components/settings/settings-sections'
import { RESPONSE_SLASH_COMMANDS } from '@/constants/response-slash-commands'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { navigate } from '@/effect-ui/router.ui'
import {
	agentCommandDiscoveryEnabledStream,
	agentSlashCommandRowsStream,
	discoverWorkspaceAgentCommandsStream,
	resolveAgentSlashCommands,
	settleWorkspacePath,
} from '@/hooks/live-queries/use-agent-slash-commands.ui'
import { hostModelRegistryStream } from '@/hooks/live-queries/use-model-registry.ui'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts.ui'
import { taskArtifactsStream } from '@/hooks/live-queries/useTaskArtifacts.ui'
import { resolveCollaborationIdentities } from '@/hooks/session-detail/response-editor-presence'
import {
	type ResponseEditorCollaboration,
	responseEditorCollaborationStream,
	type SharedResponseOptions,
	type SharedResponseSnapshot,
	sharedResponseOptionsFromKey,
} from '@/hooks/session-detail/use-response-editor-collaboration.ui'
import {
	handoffSessionToTarget,
	harnessHandoffOf,
	openHandedOffSession,
} from '@/hooks/session-detail/useHarnessHandoff.ui'
import { useApprovalStore } from '@/hooks/stores/approvalStore'
import { useCodingAgentSetupStore } from '@/hooks/stores/codingAgentSetupStore'
import { useDraftsStore } from '@/hooks/stores/draftsStore'
import { FOCUSED_AREAS } from '@/hooks/stores/focus-areas'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { useSessionInputStore } from '@/hooks/stores/sessionInputStore'
import { SessionUiStoreSchema } from '@/hooks/stores/sessionUiStore.ui'
import { type ModelType, useSettingsStore } from '@/hooks/stores/settingsStore'
import { codingAgentSetupHostStream } from '@/hooks/use-coding-agent-setup-host.ui'
import {
	createResponseEditorContentPort,
	getResponseEditorContentPort,
	type ResponseEditorContentPort,
	type ResponseEditorSubmission,
} from '@/hooks/use-response-editor-content-port'
import { deny } from '@/hooks/useApprovalActions.ui'
import { decideFastModeToggle, fastModeWarningAcknowledgedStream } from '@/hooks/useFastModeToggleGuard.ui'
import type { FileMentionSuggestionProps } from '@/hooks/useFileMentionSuggestion.ui'
import {
	commandAndClose,
	continueQuery,
	fileMentionPositionOf,
	fileMentionSuggestion,
	initialFileMentionPosition,
} from '@/hooks/useFileMentionSuggestion.ui'
import type { UseFileUploadOptions } from '@/hooks/useFileUpload.ui'
import { planFileUploads, uploadDecision, uploadFile, UploadOutcome } from '@/hooks/useFileUpload.ui'
import { isNarrowStream } from '@/hooks/useIsNarrow.ui'
import { keybindingDisplaysStream, readKeybindingDisplays } from '@/hooks/useKeybindingDisplays.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { sessionActions } from '@/hooks/useSessionActions.ui'
import { userInfoStream, type UserInfoState } from '@/hooks/useUserInfo.ui'
import { formatShortcut, type KeybindingDisplays, shortcutKeycaps } from '@/hotkeysCatalog'
import type { ArtifactViewerMode } from '@/lib/artifact-viewer-mode'
import { copyAsyncTextToClipboard } from '@/lib/clipboard'
import {
	CLAUDE_SIGN_IN_VARIANT,
	type CodingAgentSetupHost,
	type CodingAgentSetupTarget,
	getCodingAgentSetupTarget,
} from '@/lib/coding-agent-setup'
import { getContextWarningThreshold, isContextWarningShown } from '@/lib/context-warning'
import { startDocumentRootScrollGuard } from '@/lib/document-root-scroll-guard'
import { resolvePermissionsModeForSelectedModel } from '@/lib/model-permissions'
import { BUNDLED_MODEL_REGISTRY, type ModelRegistry } from '@/lib/model-registry'
import { USAGE_LIMIT_NOTICE_DISMISSED_KEY } from '@/lib/preferences'
import { recordSendScrollDiagnostic } from '@/lib/send-scroll-diagnostics'
import { type SessionStatusHost, sessionStatusLabel } from '@/lib/session-status-label'
import { registerViewportFileDrop } from '@/lib/viewport-file-drop'
import { getSessionErrorDisplayMessage, resolveSessionErrorReason } from '@/utils/session-error-messages'
import { sanitizeMessageText } from '@/utils/text-sanitization'
import { getTextFromContent } from '@/utils/tiptap-content'

import { ContextWarningBanner } from './ContextWarningBanner.ui'
import { getContinueEditorAutoFocus } from './continue-editor-focus-policy'
import { shouldFocusComposerFromPointerTarget, shouldShowLaunchDaemonAction } from './continue-session-input-utils'
import { FastModeWarningDialog } from './FastModeWarningDialog.ui'
import { type FileMentionKeyHandle, FileMentionDropdown } from './FileMentionDropdown.ui'
import { HostOfflineBadge } from './HostOfflineBadge.ui'
import { HostReturningBadge } from './HostReturningBadge.ui'
import { LaunchDaemonEntryPoint } from './launch-daemon/LaunchDaemonEntryPoint.ui'
import { SendCommentsSplitButton } from './SendCommentsSplitButton.ui'
import { getSessionStatusClass, type SessionStatus } from './session-table/types'
import { SessionCostBadge } from './SessionCostBadge.ui'
import { TokenUsageBadge } from './TokenUsageBadge.ui'
import { UsageLimitBadge } from './usage-limits/UsageLimitBadge.ui'
import { UsageLimitNotice } from './usage-limits/UsageLimitNotice.ui'
import type { DismissedUsageWindows } from './usage-limits/use-usage-limit-notice.ui'
import {
	dismissedUsageWindowsStream,
	dismissUsageLimitNotice,
	usageLimitNoticeView,
} from './usage-limits/use-usage-limit-notice.ui'

type Props = typeof ContinueSessionInputPureProps.Type
type SharedResponse = SharedResponseSnapshot & {
	binding: Extract<RichTextEditorBinding, { mode: 'collaborative' }>
	retry?: () => void
}
type ModelUsage = Record<
	string,
	{
		input_tokens: number
		output_tokens: number
		cache_read_input_tokens?: number
		cache_creation_input_tokens?: number
	}
>
type EscapeHandle = { current: (() => boolean) | null }
type FileMentionSuggestionValue = ReturnType<typeof fileMentionSuggestion>
type FileMentionPosition = typeof initialFileMentionPosition

const HANDOFF_VALUE = 'harness-handoff'
const FILE_DROP_WIDTH_CLASS = 'min-w-[300px] w-fit'

const Files = Schema.Array(Schema.instanceOf(File))
const ContentMode = Schema.Literals(['local', 'denial', 'fork', 'shared'])
const ContentRoute = Schema.Literals(['approval', 'draft'])

export const NARROW_BREAKPOINT_PX = 1100
export const ITERATE_BUTTON_NARROW_BREAKPOINT_PX = 750
export const ITERATE_BUTTON_ICON_ONLY_BREAKPOINT_PX = 570

export function getContentMode(
	hasSharedResponse: boolean,
	isDenying: boolean,
	isForkMode: boolean,
): 'local' | 'denial' | 'fork' | 'shared' {
	if (!hasSharedResponse) return 'local'
	if (isDenying) return 'denial'
	if (isForkMode) return 'fork'
	return 'shared'
}

export function getResponseEditorPlaceholder(isDenying: boolean, isForkMode: boolean, isFocused: boolean): string {
	if (isDenying) return 'Type your instructions here, then press Enter to deny with feedback...'
	if (isForkMode) return 'Enter your message to continue the conversation...'
	if (!isFocused) return 'ENTER to start typing...'
	return ''
}

export function getSharedResponseStatusLabel(status: SharedResponseSnapshot['status']): string {
	switch (status) {
		case 'view-only':
			return 'Shared response · view only'
		case 'access-lost':
			return 'Shared response access lost'
		case 'reconnecting':
			return 'Reconnecting to shared response…'
		default:
			return 'Connecting to shared response…'
	}
}

// Set of valid model option values for fast lookup
const VALID_MODEL_VALUES = new Set<string>(MODEL_OPTIONS.map((o) => o.value))

/**
 * Convert verbose model string (e.g., 'claude-opus-4-5-20251101') to short display name.
 * Returns short name for known models, fallback to 'opus' for unknown.
 * Shorthand 'opus' always resolves to latest. Removed 1M variants for 4.7/4.8
 * (and bare opus) fold to their base picker entry; 4.6 keeps its 1M distinction.
 */
export function resolveModelSlug(
	modelTag: string | null | undefined,
	provider?: ProviderOption | null,
	models: ModelRegistry = BUNDLED_MODEL_REGISTRY,
	codingAgent?: CodingAgent | null,
): ModelOption {
	if (!modelTag) return 'opus'
	const hostModel = models.hostModelFor({ agent: codingAgent, provider, model: modelTag })
	if (hostModel) return hostModel
	if (provider === 'codex' && (modelTag === 'gpt-5.3-codex' || modelTag === 'gpt-5.3-codex-spark')) {
		return 'gpt-5.5'
	}
	// If it's already a valid model option value, return it directly
	if (VALID_MODEL_VALUES.has(modelTag)) return modelTag
	if (provider === 'codex' && modelTag.startsWith('gpt-')) return 'gpt-5.5'
	// Legacy Anthropic model pattern matching
	if (modelTag.includes('sonnet-5-5') || modelTag.includes('sonnet_5_5')) return 'claude-sonnet-5-5'
	if (modelTag.includes('sonnet-5') || modelTag.includes('sonnet_5')) return 'claude-sonnet-5'
	if (modelTag.includes('sonnet') && (modelTag.includes('4-') || modelTag.includes('4_'))) {
		return 'claude-sonnet-4-6'
	}
	if (modelTag.includes('sonnet')) return 'claude-sonnet-5'
	if (modelTag.includes('haiku')) return 'claude-haiku-4-5-20251001'
	// Check specific versions BEFORE generic opus. Opus 5.5, Opus 5, and base 4.8/4.7 are 1M models,
	// so any [1m]/-1m suffix folds to the base entry.
	if (modelTag.includes('opus-5-5') || modelTag.includes('opus_5_5')) return 'claude-opus-5-5'
	if (modelTag.includes('opus-5') || modelTag.includes('opus_5')) return 'claude-opus-5'
	if (modelTag.includes('4-8') || modelTag.includes('4_8')) return 'claude-opus-4-8'
	// Check 4-5 BEFORE generic opus — 'claude-opus-4-5-20251101' must not match 4-6/4-7
	if (modelTag.includes('4-5') || modelTag.includes('4_5')) return 'claude-opus-4-5'
	// Check 4-7 BEFORE 4-6 — 'claude-opus-4-7' must not match 4-6
	if (modelTag.includes('4-7') || modelTag.includes('4_7')) return 'claude-opus-4-7'
	// Check 4-6 before generic opus — 4.6 keeps its 1M variant
	if (modelTag.includes('4-6') || modelTag.includes('4_6')) {
		if (modelTag.includes('[1m]') || modelTag.includes('-1m')) return 'claude-opus-4-6-1m'
		return 'claude-opus-4-6'
	}
	// Generic opus fallback to shorthand (latest); stale opus-1m / opus[1m] folds here too
	if (modelTag.includes('opus')) return 'opus'
	return 'opus'
}

export function getCodelayerAuthRemediationLabel(
	codingAgent: CodingAgent | undefined,
	errorMessage: string | null | undefined,
): string | null {
	if (codingAgent !== 'codelayer') return null
	return matchCodelayerAuthError(errorMessage)
}

export function isContinueSubmissionDisabled(input: {
	canPrompt: boolean
	sharedWritable: boolean
	disabled: boolean
	isSubmitting: boolean
	isHostOffline: boolean
	pendingUploadCount: number
	hasText: boolean
	isRunning: boolean
	hasPendingApprovals: boolean
}) {
	if (
		!input.canPrompt ||
		!input.sharedWritable ||
		input.disabled ||
		input.isSubmitting ||
		input.isHostOffline ||
		input.pendingUploadCount > 0
	)
		return true
	return !input.isRunning && !input.hasText && !input.hasPendingApprovals
}

// ===== Props, events, model, messages =====

/** `children` of the React props is `handoff`: the one extra item the wired caller appended to the model menu. */
export const ContinueSessionInputPureProps = Schema.Struct({
	// `onFocusChange`, `onSubmit` and the other callbacks are events; `has*` stand for callbacks that were optional.
	sharedResponse: Schema.optional(opaque<SharedResponse>()),
	forkContent: Schema.optional(Schema.NullOr(opaque<Content>())),
	isSubmitting: Schema.optional(Schema.Boolean),
	disabled: Schema.optional(Schema.Boolean),
	canPrompt: Schema.Boolean,
	canManageSession: Schema.Boolean,
	className: Schema.optional(Schema.String),
	/** The model menu's one extra item, "Hand off to <target>"; `blockedReason` disables it and shows below it. */
	handoff: Schema.optional(
		Schema.Struct({ targetLabel: Schema.String, blockedReason: Schema.NullOr(Schema.String) }),
	),
	sessionId: Schema.String,
	/** The ref the React props gave to the parent: the composer fills `current` with the editor's handle. */
	editorRef: Schema.optional(opaque<RefObject<RichTextEditorRef | null>>()),
	permissionsMode: Schema.optional(opaque<PermissionsMode>()),
	showAutoAdvance: Schema.optional(Schema.Boolean),
	autoAdvanceEnabled: Schema.optional(Schema.Boolean),
	autoAdvanceNextStepName: Schema.optional(Schema.String),
	isArchived: Schema.optional(Schema.Boolean),
	sessionStatus: Schema.optional(Schema.String),
	showFork: Schema.optional(Schema.Boolean),
	forkDisabled: Schema.optional(Schema.Boolean),
	isForkMode: Schema.optional(Schema.Boolean),
	archiveOnFork: Schema.optional(Schema.Boolean),
	forkedFromMessage: Schema.optional(Schema.NullOr(Schema.String)),
	modelSelectorOpen: Schema.optional(Schema.Boolean),
	contextWindowTokens: Schema.optional(Schema.NullOr(Schema.Number)),
	contextWindowLimit: Schema.optional(Schema.NullOr(Schema.Number)),
	model: Schema.optional(Schema.NullOr(Schema.String)),
	resolvedModel: Schema.optional(Schema.NullOr(Schema.String)),
	totalCostUsd: Schema.optional(Schema.NullOr(Schema.Number)),
	modelUsage: Schema.optional(opaque<ModelUsage | string | null | undefined>()),
	errorMessage: Schema.optional(Schema.NullOr(Schema.String)),
	errorReason: Schema.optional(opaque<SessionErrorReason | null | undefined>()),
	isHostOffline: Schema.optional(Schema.Boolean),
	isHostStarting: Schema.optional(Schema.Boolean),
	isHostUpdating: Schema.optional(Schema.Boolean),
	hostName: Schema.optional(Schema.NullOr(Schema.String)),
	statusHost: Schema.optional(Schema.NullOr(opaque<SessionStatusHost>())),
	hostUsageLimits: Schema.optional(Schema.NullOr(opaque<ClaudeUsageLimits>())),
	canLaunchLocalDaemon: Schema.optional(Schema.Boolean),
	hasLaunchDaemon: Schema.optional(Schema.Boolean),
	isDenying: Schema.optional(Schema.Boolean),
	isDenySubmitting: Schema.optional(Schema.Boolean),
	/** `denyRef.submitDeny()`: a request per new id; the id the composer mounts with is ignored. */
	denyCommand: Schema.optional(Schema.Struct({ id: Schema.Number })),
	hasPendingApprovals: Schema.optional(Schema.Boolean),
	iterateSlashCommand: Schema.optional(Schema.NullOr(Schema.String)),
	hasIterateAction: Schema.optional(Schema.Boolean),
	pendingUploadCount: Schema.optional(Schema.Number),
	responseEditorDisabled: Schema.optional(Schema.Boolean),
	taskId: Schema.optional(Schema.NullOr(Schema.String)),
	taskSlug: Schema.optional(Schema.NullOr(Schema.String)),
	workingDirectory: Schema.optional(Schema.NullOr(Schema.String)),
	slashCommands: Schema.optional(opaque<SlashCommand[]>()),
	codingAgent: Schema.optional(opaque<CodingAgent | undefined>()),
	provider: Schema.optional(Schema.NullOr(opaque<ProviderOption>())),
	setupHost: Schema.optional(Schema.NullOr(opaque<CodingAgentSetupHost>())),
	models: Schema.optional(opaque<ModelRegistry>()),
	effort: Schema.optional(Schema.NullOr(Schema.String)),
	fastMode: Schema.optional(Schema.NullOr(Schema.Boolean)),
	showSessionCosts: Schema.optional(Schema.Boolean),
	showContextWarning: Schema.optional(Schema.Boolean),
	commentDeliveryOwner: Schema.optional(opaque<NonNullable<ArtifactViewerMode['commentDeliveryOwner']>>()),
	/** `onQueue` was given: the primary action queues while the agent runs. */
	canQueue: Schema.optional(Schema.Boolean),
	/** `onInterrupt` was given. */
	canInterrupt: Schema.optional(Schema.Boolean),
	/** The callback returned `false` for a message, which kept the editor text; the wired caller always does. */
	keepTextOnInterrupt: Schema.optional(Schema.Boolean),
})

export const ContinueSessionInputPureEvents = UiSchema.TaggedEnum({
	RequestedSubmit: {
		text: Schema.String,
		model: opaque<ModelType>(),
		permissionsMode: opaque<PermissionsMode>(),
		sharedSubmission: Schema.optional(opaque<ResponseEditorSubmission>()),
	},
	RequestedInterrupt: { message: Schema.optional(Schema.String) },
	RequestedQueue: { text: Schema.String, sharedSubmission: Schema.optional(opaque<ResponseEditorSubmission>()) },
	ChangedForkContent: { content: Schema.NullOr(opaque<Content>()) },
	Focused: {},
	Blurred: {},
	RequestedToggleBypass: {},
	PickedPermissionMode: { mode: opaque<PermissionsModeNoBypass>() },
	RequestedToggleAutoAdvance: {},
	RequestedToggleArchive: {},
	RequestedFork: {},
	RequestedChangeModelSelectorOpen: { open: Schema.Boolean },
	RequestedLaunchDaemon: {},
	RequestedCancelDeny: {},
	RequestedSubmitDeny: { message: Schema.String },
	ChangedDenyContentText: { text: Schema.NullOr(Schema.String) },
	RequestedIterateInNewSession: {},
	ChangedArchiveOnFork: { value: Schema.Boolean },
	RequestedForkConfirm: { text: Schema.String },
	RequestedForkCancel: {},
	RequestedUploadFiles: { files: Files },
	RequestedUpdateModel: { sessionId: Schema.String, model: Schema.String },
	RequestedUpdateEffort: { sessionId: Schema.String, effort: Schema.NullOr(Schema.String) },
	RequestedUpdateFastMode: { sessionId: Schema.String, fastMode: Schema.NullOr(Schema.Boolean) },
	RequestedHandoff: {},
})
type Events = typeof ContinueSessionInputPureEvents.Type
const Events = ContinueSessionInputPureEvents

const Model = Schema.Struct({
	isDragging: Schema.Boolean,
	isFocused: Schema.Boolean,
	effortSelectorOpen: Schema.Boolean,
	fastModePendingEnable: Schema.Boolean,
	fastModeAcknowledged: Schema.Boolean,
	internalModelSelectorOpen: Schema.Boolean,
	internalBypassEnabled: Schema.Boolean,
	sendMessageKeybinding: Schema.Literals(['enter', 'mod+enter']),
	keybindingDisplays: opaque<KeybindingDisplays>(),
	privateContent: Schema.NullOr(opaque<Content>()),
	denyContent: Schema.NullOr(opaque<Content>()),
	dismissedUsageWindows: opaque<DismissedUsageWindows>(),
	editor: Schema.NullOr(opaque<Editor>()),
	fileMentionSuggestion: opaque<FileMentionSuggestionValue>(),
	fileMentionOpen: Schema.Boolean,
	fileMentionPosition: opaque<FileMentionPosition>(),
	fileMentionQuery: Schema.String,
	fileMentionProps: Schema.NullOr(opaque<FileMentionSuggestionProps>()),
	fileMentionKeyHandle: opaque<FileMentionKeyHandle>(),
	escapeHandle: opaque<EscapeHandle>(),
	isNarrow: Schema.Boolean,
	isIterateButtonNarrow: Schema.Boolean,
	isIterateButtonIconOnly: Schema.Boolean,
	wasDenying: Schema.Boolean,
	handledDenyCommandId: Schema.Number,
})
type Model = typeof Model.Type

const CapturePurpose = Schema.Literals(['submit', 'queue'])

const Message = UiSchema.TaggedEnum({
	// Sources
	ChangedSendMessageKeybinding: { keybinding: Schema.Literals(['enter', 'mod+enter']) },
	ChangedKeybindingDisplays: { displays: opaque<KeybindingDisplays>() },
	ChangedFastModeAcknowledged: { acknowledged: Schema.Boolean },
	ChangedPrivateContent: { content: Schema.NullOr(opaque<Content>()) },
	ChangedDenyContent: { content: Schema.NullOr(opaque<Content>()) },
	ChangedDismissedUsageWindows: { dismissed: opaque<DismissedUsageWindows>() },
	SyncedDenying: { isDenying: Schema.Boolean },
	ReportedDenyContentText: { text: Schema.NullOr(Schema.String) },
	SyncedDenyCommand: { id: Schema.Number },
	// The file mention suggestion
	CreatedFileMentionSuggestion: { suggestion: opaque<FileMentionSuggestionValue>() },
	StartedFileMention: { props: opaque<FileMentionSuggestionProps>() },
	UpdatedFileMention: { props: opaque<FileMentionSuggestionProps>() },
	ExitedFileMention: {},
	EscapedFileMention: {},
	PickedFileMentionItem: {
		item: Schema.Struct({
			id: Schema.String,
			label: Schema.String,
			isDirectory: Schema.Boolean,
			isArtifact: Schema.Boolean,
		}),
	},
	RequestedContinueFileMentionQuery: { text: Schema.String },
	// The editor
	CreatedEditor: { editor: opaque<Editor>() },
	ChangedEditorContent: { value: opaque<Content>() },
	PressedEditorSubmit: {},
	FocusedEditor: {},
	BlurredEditor: {},
	PastedEditorFiles: { files: Files },
	// The surface's mount
	ChangedIsNarrow: { isNarrow: Schema.Boolean },
	ChangedIsIterateButtonNarrow: { isNarrow: Schema.Boolean },
	ChangedIsIterateButtonIconOnly: { isNarrow: Schema.Boolean },
	PressedComposerBackground: {},
	StartedDragging: {},
	StoppedDragging: {},
	DroppedFiles: { files: Files },
	PressedInterruptAndSendShortcut: {},
	EscapedForkMode: {},
	// Controls
	ClickedSend: {},
	ClickedInterrupt: {},
	ClickedInterruptAndSend: {},
	ClickedQueue: {},
	ClickedCancelDeny: {},
	ClickedDeny: {},
	ClickedForkConfirm: {},
	ClickedForkCancel: {},
	ChangedArchiveOnForkCheckbox: { value: Schema.Boolean },
	ToggledBypass: {},
	PickedPermissionModeButton: { mode: opaque<PermissionsModeNoBypass>() },
	ToggledAutoAdvance: {},
	ToggledArchive: {},
	ClickedFork: {},
	PickedFiles: { files: Files },
	ClickedIterateInNewSession: {},
	SubmittedComments: { text: Schema.String },
	ClearedEditorForComments: {},
	RequestedOpenModelSelector: {},
	RequestedCloseModelSelector: {},
	PickedModelMenuItem: { value: Schema.String },
	RequestedOpenEffortSelector: {},
	RequestedCloseEffortSelector: {},
	PickedEffort: { effort: Schema.String },
	ToggledFastMode: { next: Schema.Boolean },
	RequestedOpenChangeFastModeDialog: { open: Schema.Boolean },
	ConfirmedFastMode: { dontAskAgain: Schema.Boolean },
	ClickedLaunchDaemon: {},
	ClickedOpenClaudeSignIn: {},
	ClickedOpenCodelayerSetup: {},
	ClickedOpenDiagnostics: {},
	ClickedDismissContextWarning: {},
	ClickedDismissUsageNotice: {},
	RequestedRetrySharedResponse: {},
	// Results
	CapturedSubmission: {
		purpose: CapturePurpose,
		text: Schema.String,
		sharedSubmission: Schema.optional(opaque<ResponseEditorSubmission>()),
	},
})
type Message = typeof Message.Type
type Context = Component.Update<Model, Message, Events, Props>
type Step = ReturnType<Context['evolve']>

// ===== Commands =====

const DiagnosticPhase = Schema.String

const RecordPhase = Command.make(
	'app/continueSessionInput/RecordPhase',
	{ args: { phase: DiagnosticPhase } },
	({ phase }) =>
		Effect.sync(() => {
			recordSendScrollDiagnostic(phase)
			return Component.noop
		}),
)

const EditorAction = Command.make(
	'app/continueSessionInput/EditorAction',
	{
		args: {
			editor: Schema.NullOr(opaque<Editor>()),
			action: Schema.Literals(['blur', 'blurImmediately', 'focus']),
		},
	},
	({ editor, action }) =>
		Effect.sync(() => {
			if (editor && !editor.isDestroyed) {
				if (action === 'blur') {
					recordSendScrollDiagnostic('editor_blur_requested')
					editor.commands.blur()
					recordSendScrollDiagnostic('editor_blur_returned')
				} else if (action === 'blurImmediately') {
					editor.view.dom.blur()
				} else {
					editor.commands.focus()
				}
			}
			return Component.noop
		}),
)

// `clearComposer`'s first half: stop the root scroll jump, then blur at once.
const PrepareClear = Command.make(
	'app/continueSessionInput/PrepareClear',
	{ args: { editor: Schema.NullOr(opaque<Editor>()) } },
	({ editor }) =>
		Effect.sync(() => {
			startDocumentRootScrollGuard()
			if (editor && !editor.isDestroyed) {
				editor.view.dom.blur()
			}
			return Component.noop
		}),
)

const SetContent = Command.make(
	'app/continueSessionInput/SetContent',
	{ args: { sessionId: Schema.String, route: ContentRoute, content: Schema.NullOr(opaque<Content>()) } },
	({ sessionId, route, content }) =>
		Effect.sync(() => {
			if (route === 'approval') {
				useApprovalStore.getState().setDenyContent(content)
			} else if (content == null) {
				useDraftsStore.getState().clearDraft(sessionId)
			} else {
				useDraftsStore.getState().setDraft(sessionId, content)
			}
			return Component.noop
		}),
)

// `captureResponseSubmission()`: the text to send, and the shared document's submission when the editor is shared.
const CaptureSubmission = Command.make(
	'app/continueSessionInput/CaptureSubmission',
	{
		args: {
			purpose: CapturePurpose,
			editor: Schema.NullOr(opaque<Editor>()),
			text: Schema.String,
		},
	},
	({ purpose, editor, text }) =>
		Effect.sync(() => {
			const port = getResponseEditorContentPort(editor)
			const submission = port?.beginSubmission()
			const shared = port?.mode === 'shared'
			const captured = Message.CapturedSubmission({
				purpose,
				text: shared && port ? port.serialize() : text,
				sharedSubmission: shared ? submission : undefined,
			})
			if (purpose === 'submit') {
				recordSendScrollDiagnostic('composer_submit_entered')
			}
			return captured
		}),
)

// The end of `handleSubmit`, after `onSubmit`.
const FinishSubmit = Command.make(
	'app/continueSessionInput/FinishSubmit',
	{ args: { editor: Schema.NullOr(opaque<Editor>()), clears: Schema.Boolean } },
	({ editor, clears }) =>
		Effect.sync(() => {
			recordSendScrollDiagnostic('composer_submit_returned')
			startDocumentRootScrollGuard()
			recordSendScrollDiagnostic('root_scroll_guard_started')
			if (clears && editor && !editor.isDestroyed) {
				recordSendScrollDiagnostic('editor_immediate_blur_requested')
				editor.view.dom.blur()
				recordSendScrollDiagnostic('editor_immediate_blur_returned')
			}
			return Component.noop
		}),
)

const RecordDraftClear = Command.make('app/continueSessionInput/RecordDraftClear', { args: {} }, () =>
	Effect.sync(() => {
		recordSendScrollDiagnostic('composer_draft_clear_requested')
		return Component.noop
	}),
)

const HideContextWarning = Command.make('app/continueSessionInput/HideContextWarning', { args: {} }, () =>
	Effect.sync(() => {
		useSettingsStore.getState().hideContextWarning()
		return Component.noop
	}),
)

const AcknowledgeFastModeWarning = Command.make(
	'app/continueSessionInput/AcknowledgeFastModeWarning',
	{ args: {} },
	() =>
		Effect.sync(() => {
			useSettingsStore.getState().acknowledgeFastModeWarning()
			return Component.noop
		}),
)

const OpenCodingAgentSetup = Command.make(
	'app/continueSessionInput/OpenCodingAgentSetup',
	{ args: { target: opaque<CodingAgentSetupTarget>() } },
	({ target }) =>
		Effect.sync(() => {
			useCodingAgentSetupStore.getState().open({ target })
			return Component.noop
		}),
)

// `navigateToSettings(navigate, 'diagnostics')`.
const OpenDiagnostics = Command.make('app/continueSessionInput/OpenDiagnostics', { args: {} }, () =>
	navigate({ to: SETTINGS_SECTION_PATHS.diagnostics }).pipe(Effect.as(Component.noop)),
)

const DismissUsageNotice = Command.make(
	'app/continueSessionInput/DismissUsageNotice',
	{ args: { windowKey: Schema.NullOr(Schema.String), resetsAt: Schema.NullOr(Schema.Number) } },
	({ windowKey, resetsAt }) =>
		Effect.gen(function* () {
			const now = yield* Clock.currentTimeMillis
			if (windowKey !== null) {
				dismissUsageLimitNotice({ windowKey, resetsAt, now })
			}
			return Component.noop
		}),
)

const CompleteFileMention = Command.make(
	'app/continueSessionInput/CompleteFileMention',
	{
		args: {
			props: Schema.NullOr(opaque<FileMentionSuggestionProps>()),
			item: Schema.Struct({
				id: Schema.String,
				label: Schema.String,
				isDirectory: Schema.Boolean,
				isArtifact: Schema.Boolean,
			}),
		},
	},
	({ props, item }) => commandAndClose(props, item).pipe(Effect.as(Component.noop)),
)

const ContinueFileMention = Command.make(
	'app/continueSessionInput/ContinueFileMention',
	{ args: { props: Schema.NullOr(opaque<FileMentionSuggestionProps>()), text: Schema.String } },
	({ props, text }) => continueQuery(props, text).pipe(Effect.as(Component.noop)),
)

// ===== The surface's mount =====

interface AppliedEditor {
	readonly editor: Editor | null
	readonly contentMode: typeof ContentMode.Type
	readonly canClear: boolean
	readonly sharedDocument: Y.Doc | undefined
	readonly canInsert: boolean
}

const handleOf = (editor: Editor): RichTextEditorRef => ({
	editor,
	focus: () => editor.commands.focus(),
	focusEnd: () => editor.commands.focus('end'),
	blur: () => editor.commands.blur(),
	blurImmediately: () => editor.view.dom.blur(),
})

// What the React component did around the composer's root element: the drag-and-drop state, the pointer-down focus, the
// Ctrl+Enter shortcut, the three `useIsNarrow` observers, `useViewportFileDrop`, the append handler of `sessionInputStore`,
// the editor's content port and the imperative handle, and the editor's Escape. An element takes one mount, so it is one.
const TrackComposer = Mount.makeStream(
	'app/continueSessionInput/TrackComposer',
	{
		args: {
			canPrompt: Schema.Boolean,
			canEditPrompt: Schema.Boolean,
			isHostOffline: Schema.Boolean,
			hasTask: Schema.Boolean,
			isForkMode: Schema.Boolean,
			canInterruptAndSendShortcut: Schema.Boolean,
			editor: Schema.NullOr(opaque<Editor>()),
			contentMode: ContentMode,
			canClear: Schema.Boolean,
			sharedDocument: opaque<Y.Doc | undefined>(),
			canInsert: Schema.Boolean,
			editorRef: opaque<RefObject<RichTextEditorRef | null> | undefined>(),
			escapeHandle: opaque<EscapeHandle>(),
		},
	},
	(node: HTMLElement, args, changes) =>
		Stream.callback<Message>(
			Effect.fnUntraced(function* (queue) {
				const send = (message: Message) => {
					Queue.offerUnsafe(queue, message)
				}
				const state = { args, dragCounter: 0 }

				const onDragEnter = (event: DragEvent) => {
					const current = state.args
					if (!current.canEditPrompt || current.isHostOffline) {
						return
					}
					event.preventDefault()
					event.stopPropagation()
					state.dragCounter += 1
					if (current.canPrompt && current.hasTask && dragCarriesFiles(event.dataTransfer)) {
						send(Message.StartedDragging())
					}
				}
				const onDragLeave = (event: DragEvent) => {
					event.preventDefault()
					event.stopPropagation()
					state.dragCounter -= 1
					if (state.dragCounter === 0) {
						send(Message.StoppedDragging())
					}
				}
				const onDragOver = (event: DragEvent) => {
					event.preventDefault()
					event.stopPropagation()
				}
				const onDrop = (event: DragEvent) => {
					const current = state.args
					if (!current.canEditPrompt || current.isHostOffline) {
						return
					}
					event.preventDefault()
					event.stopPropagation()
					state.dragCounter = 0
					send(Message.StoppedDragging())
					if (!current.canPrompt || !current.hasTask) {
						return
					}
					// Reads dataTransfer before yielding; the event's data is gone after that.
					void readDroppedFiles(event.dataTransfer).then((files) => {
						if (files.length > 0) {
							send(Message.DroppedFiles({ files }))
						}
					})
				}
				const onPointerDown = (event: PointerEvent) => {
					if (state.args.canEditPrompt && shouldFocusComposerFromPointerTarget(event.target)) {
						send(Message.PressedComposerBackground())
					}
				}
				const onKeyDown = (event: KeyboardEvent) => {
					if (
						state.args.canInterruptAndSendShortcut &&
						event.ctrlKey &&
						!event.metaKey &&
						event.key === 'Enter'
					) {
						event.preventDefault()
						event.stopPropagation()
						send(Message.PressedInterruptAndSendShortcut())
					}
				}

				yield* Effect.acquireRelease(
					Effect.sync(() => {
						node.addEventListener('dragenter', onDragEnter)
						node.addEventListener('dragleave', onDragLeave)
						node.addEventListener('dragover', onDragOver)
						node.addEventListener('drop', onDrop)
						node.addEventListener('pointerdown', onPointerDown)
						node.addEventListener('keydown', onKeyDown)
					}),
					() =>
						Effect.sync(() => {
							node.removeEventListener('dragenter', onDragEnter)
							node.removeEventListener('dragleave', onDragLeave)
							node.removeEventListener('dragover', onDragOver)
							node.removeEventListener('drop', onDrop)
							node.removeEventListener('pointerdown', onPointerDown)
							node.removeEventListener('keydown', onKeyDown)
						}),
				)

				yield* Stream.runForEach(isNarrowStream(node, NARROW_BREAKPOINT_PX), (isNarrow) =>
					Effect.sync(() => send(Message.ChangedIsNarrow({ isNarrow }))),
				).pipe(Effect.forkScoped)
				yield* Stream.runForEach(isNarrowStream(node, ITERATE_BUTTON_NARROW_BREAKPOINT_PX), (isNarrow) =>
					Effect.sync(() => send(Message.ChangedIsIterateButtonNarrow({ isNarrow }))),
				).pipe(Effect.forkScoped)
				yield* Stream.runForEach(isNarrowStream(node, ITERATE_BUTTON_ICON_ONLY_BREAKPOINT_PX), (isNarrow) =>
					Effect.sync(() => send(Message.ChangedIsIterateButtonIconOnly({ isNarrow }))),
				).pipe(Effect.forkScoped)

				// A file may also be dropped anywhere in the viewport, not just on the box.
				const viewportHandler = (files: File[]) => {
					send(Message.DroppedFiles({ files }))
				}
				yield* Effect.acquireRelease(
					Effect.sync(() =>
						registerViewportFileDrop({
							getHandler: () =>
								state.args.canEditPrompt && !state.args.isHostOffline && state.args.hasTask
									? viewportHandler
									: null,
						}),
					),
					(unregister) => Effect.sync(unregister),
				)

				// SendCommentsSplitButton appends its comments through the store.
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						useSessionInputStore.getState().setAppendHandler((text) => {
							getResponseEditorContentPort(state.args.editor)?.insert(`\n\n${text}`, 'end')
						})
					}),
					() => Effect.sync(() => useSessionInputStore.getState().setAppendHandler(null)),
				)

				// In fork mode the first Escape cancels the fork; the second blurs normally.
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						args.escapeHandle.current = () => {
							if (state.args.isForkMode) {
								send(Message.EscapedForkMode())
								return true
							}
							useFocusStore.getState().focusMain()
							return false
						}
					}),
					() =>
						Effect.sync(() => {
							args.escapeHandle.current = null
						}),
				)

				// `bindEditor`: the content port and the imperative handle follow the editor and what it was created for.
				const editorState: {
					applied: AppliedEditor | undefined
					port: ResponseEditorContentPort | undefined
					handle: RichTextEditorRef | undefined
					ref: RefObject<RichTextEditorRef | null> | undefined
				} = { applied: undefined, port: undefined, handle: undefined, ref: undefined }
				const releaseEditor = () => {
					editorState.port?.dispose()
					editorState.port = undefined
					if (editorState.handle && editorState.ref && editorState.ref.current === editorState.handle) {
						editorState.ref.current = null
					}
					editorState.handle = undefined
				}
				const syncEditor = () => {
					const current = state.args
					const applied = editorState.applied
					if (
						applied !== undefined &&
						applied.editor === current.editor &&
						applied.contentMode === current.contentMode &&
						applied.canClear === current.canClear &&
						applied.sharedDocument === current.sharedDocument &&
						applied.canInsert === current.canInsert &&
						editorState.ref === current.editorRef
					) {
						return
					}
					releaseEditor()
					editorState.applied = {
						editor: current.editor,
						contentMode: current.contentMode,
						canClear: current.canClear,
						sharedDocument: current.sharedDocument,
						canInsert: current.canInsert,
					}
					editorState.ref = current.editorRef
					if (!current.editor) {
						return
					}
					editorState.port = createResponseEditorContentPort({
						editor: current.editor,
						mode: current.contentMode,
						canClear: current.canClear,
						sharedDocument: current.sharedDocument,
						canInsert: current.canInsert,
					})
					editorState.handle = handleOf(current.editor)
					if (current.editorRef) {
						current.editorRef.current = editorState.handle
					}
				}
				yield* Effect.acquireRelease(Effect.sync(syncEditor), () => Effect.sync(releaseEditor))
				yield* Stream.runForEach(changes, (next) =>
					Effect.sync(() => {
						state.args = next
						syncEditor()
					}),
				).pipe(Effect.forkScoped)
			}),
		),
)

// ===== Derived values =====

const contentRouteOf = (props: Props): 'approval' | 'fork' | 'none' | 'draft' => {
	if (props.sharedResponse && props.isDenying === true) {
		return 'approval'
	}
	if (props.sharedResponse && props.isForkMode === true) {
		return 'fork'
	}
	return props.sharedResponse ? 'none' : 'draft'
}

const contentOf = (props: Props, model: Model): Content | null => {
	const sharedResponse = props.sharedResponse
	const isDenying = props.isDenying ?? false
	const isForkMode = props.isForkMode ?? false
	if (sharedResponse && (isDenying || isForkMode)) {
		return isDenying ? model.denyContent : (props.forkContent ?? null)
	}
	return sharedResponse ? sharedResponse.content : model.privateContent
}

// The render body of the React component, as one function: the view and the handlers read the same values.
const derive = (props: Props, model: Model) => {
	const sharedResponse = props.sharedResponse
	const isDenying = props.isDenying ?? false
	const isForkMode = props.isForkMode ?? false
	const isHostOffline = props.isHostOffline ?? false
	const isSubmitting = props.isSubmitting ?? false
	const isDenySubmitting = props.isDenySubmitting ?? false
	const responseEditorDisabled = props.responseEditorDisabled ?? false
	const hasPendingApprovals = props.hasPendingApprovals ?? false
	const pendingUploadCount = props.pendingUploadCount ?? 0
	const taskId = props.taskId ?? null
	const taskSlug = props.taskSlug ?? null
	const provider = props.provider ?? null
	const models = props.models ?? BUNDLED_MODEL_REGISTRY
	const sessionStatus = props.sessionStatus
	const sessionModel = props.model
	const permissionsMode = props.permissionsMode
	const canPrompt = props.canPrompt
	const contentMode = getContentMode(Boolean(sharedResponse), isDenying, isForkMode)
	const privateMode = sharedResponse !== undefined && (isDenying || isForkMode)
	const content = contentOf(props, model)
	const sharedWritable = privateMode || !sharedResponse || sharedResponse.status === 'connected'
	const canEditPrompt = canPrompt && sharedWritable
	const canUseFiles = canEditPrompt && !isHostOffline
	const text = sanitizeMessageText(getTextFromContent(content))
	const hasText = !!text.trim()
	const isWaitingForUsageLimit = sessionStatus === 'waiting_for_usage_limit'
	const isRunning = sessionStatus === 'running' || isWaitingForUsageLimit
	const isTransitional = ['launching', 'interrupt_requested', 'waiting_for_agent', 'resuming'].includes(
		sessionStatus ?? '',
	)
	const isNeedsApproval = sessionStatus === 'needs_approval'
	const canQueue = props.canQueue ?? false
	const canInterrupt = props.canInterrupt ?? false
	const usageNotice = usageLimitNoticeView({
		hostUsageLimits: props.hostUsageLimits,
		model: sessionModel,
		resolvedModel: props.resolvedModel,
		isParked: isWaitingForUsageLimit,
		suppressed: isDenying,
		dismissed: model.dismissedUsageWindows,
	})
	const showLaunchDaemonAction = shouldShowLaunchDaemonAction({
		isHostOffline,
		canLaunchLocalDaemon: props.canManageSession && (props.canLaunchLocalDaemon ?? false),
		onLaunchDaemon: props.hasLaunchDaemon === true ? () => {} : undefined,
	})
	const contextWarningThreshold = getContextWarningThreshold(provider, sessionModel)
	const showIterateButton =
		!!props.iterateSlashCommand &&
		props.contextWindowTokens != null &&
		props.contextWindowTokens >= contextWarningThreshold &&
		!isRunning &&
		!isTransitional
	const modelSlug = resolveModelSlug(sessionModel, provider, models, props.codingAgent)
	const modelCapabilities = models.capabilitiesOf({ agent: props.codingAgent, provider, model: modelSlug })
	const isAgentSettingsLocked = props.codingAgent != null && !isLaunchableCodingAgent(props.codingAgent)
	const isEffortDisabled = !canEditPrompt || isAgentSettingsLocked || sessionStatus === 'interrupt_requested'
	const isFastModeDisabled = isEffortDisabled
	const isModelSelectorDisabled = isEffortDisabled
	const isModelSelectorControlled = props.modelSelectorOpen !== undefined
	const requestedModelSelectorOpen = isModelSelectorControlled
		? (props.modelSelectorOpen ?? false)
		: model.internalModelSelectorOpen
	const modelSelectorOpen = canEditPrompt && requestedModelSelectorOpen
	const isControlled = permissionsMode !== undefined
	const bypassEnabled = isControlled ? permissionsMode === 'bypass' : model.internalBypassEnabled
	const autoAcceptEnabled = isControlled ? permissionsMode === 'accept_edits' : false
	const submitDisabled = isContinueSubmissionDisabled({
		canPrompt,
		sharedWritable,
		disabled: props.disabled ?? false,
		isSubmitting,
		isHostOffline,
		pendingUploadCount,
		hasText,
		isRunning,
		hasPendingApprovals,
	})
	const permissionsModeToSend: PermissionsMode = (() => {
		if (isControlled && permissionsMode !== undefined) {
			return permissionsMode
		}
		if (bypassEnabled) {
			return 'bypass'
		}
		return autoAcceptEnabled ? 'accept_edits' : 'default'
	})()
	const submitKey = formatShortcut(model.keybindingDisplays.sendMessage)
	const canInterruptAndSend = canEditPrompt && !isHostOffline && isRunning && hasText && canQueue && canInterrupt
	const errorReason = props.errorReason
	const displayErrorMessage = getSessionErrorDisplayMessage(errorReason, props.errorMessage)
	const setupHost = props.setupHost ?? null
	return {
		sharedResponse,
		isDenying,
		isForkMode,
		isHostOffline,
		isSubmitting,
		isDenySubmitting,
		responseEditorDisabled,
		hasPendingApprovals,
		pendingUploadCount,
		taskId,
		taskSlug,
		hasTask: Boolean(taskId && taskSlug),
		provider,
		models,
		sessionStatus,
		sessionModel,
		canPrompt,
		contentMode,
		privateMode,
		content,
		sharedWritable,
		canEditPrompt,
		canUseFiles,
		text,
		hasText,
		isWaitingForUsageLimit,
		isRunning,
		isTransitional,
		isNeedsApproval,
		canQueue,
		canInterrupt,
		usageNotice,
		showLaunchDaemonAction,
		contextWarningThreshold,
		showIterateButton,
		model: modelSlug,
		modelCapabilities,
		isAgentSettingsLocked,
		isEffortDisabled,
		isFastModeDisabled,
		isModelSelectorDisabled,
		isModelSelectorControlled,
		modelSelectorOpen,
		isControlled,
		bypassEnabled,
		submitDisabled,
		permissionsModeToSend,
		submitKey,
		sendKey: isRunning && !hasText ? 'Ctrl+C' : submitKey,
		canInterruptAndSend,
		showNarrowQueueControls: canInterruptAndSend && model.isNarrow,
		errorReason,
		displayErrorMessage,
		isClaudeCodeSessionIdFailure: resolveSessionErrorReason(errorReason, props.errorMessage) === 'start_failed',
		codelayerAuthRemediationLabel: getCodelayerAuthRemediationLabel(props.codingAgent, props.errorMessage),
		codelayerSetupTarget: getCodingAgentSetupTarget({ agent: props.codingAgent, provider, host: setupHost }),
		claudeSignInTarget:
			setupHost && errorReason === 'auth_required' ? { variant: CLAUDE_SIGN_IN_VARIANT, host: setupHost } : null,
		isResponseEditorDisabled:
			!canEditPrompt || responseEditorDisabled || isHostOffline || isSubmitting || isDenySubmitting,
	}
}
type Derived = ReturnType<typeof derive>

// ===== Steps =====

const setContentStep = ($: Context, step: Step, next: Content | null): Step => {
	const route = contentRouteOf($.props)
	if (route === 'fork') {
		return step.emit(Events.ChangedForkContent({ content: next }))
	}
	if (route === 'none') {
		return step
	}
	return step.run(SetContent.make({ sessionId: $.props.sessionId, route, content: next }))
}

// `clearComposer`.
const clearComposerStep = ($: Context, d: Derived, step: Step): Step => {
	if (d.sharedResponse && !d.isDenying && !d.isForkMode) {
		return step
	}
	return setContentStep($, step.run(PrepareClear.make({ editor: $.model.editor })), null)
}

const blurStep = ($: Context, step: Step): Step =>
	step.run(EditorAction.make({ editor: $.model.editor, action: 'blur' }))

// `setModelSelectorOpen`.
const setModelSelectorOpenStep = ($: Context, d: Derived, step: Step, open: boolean): Step =>
	d.isModelSelectorControlled
		? step.emit(Events.RequestedChangeModelSelectorOpen({ open }))
		: step.evolve({ internalModelSelectorOpen: open })

// `handleModelSelectorOpenChange`.
const changeModelSelectorOpenStep = ($: Context, open: boolean): Step => {
	const d = derive($.props, $.model)
	const step = $.evolve({})
	if (open && (!d.canEditPrompt || d.isAgentSettingsLocked)) {
		return step
	}
	return setModelSelectorOpenStep($, d, step, open)
}

// `handleModelChange`.
const changeModelStep = ($: Context, newModel: string): Step => {
	const d = derive($.props, $.model)
	const step = $.evolve({})
	if (!d.canEditPrompt || d.isAgentSettingsLocked) {
		return step
	}
	const { props } = $
	const sessionId = props.sessionId
	let next = step.emit(Events.RequestedUpdateModel({ sessionId, model: newModel }))
	const nextModel = resolveModelSlug(newModel, d.provider, d.models, props.codingAgent)
	const nextCapabilities = d.models.capabilitiesOf({
		agent: props.codingAgent,
		provider: d.provider,
		model: nextModel,
	})
	if (!nextCapabilities.effort.supported && props.effort != null) {
		next = next.emit(Events.RequestedUpdateEffort({ sessionId, effort: null }))
	}
	if (!nextCapabilities.fastMode.supported && props.fastMode) {
		next = next.emit(Events.RequestedUpdateFastMode({ sessionId, fastMode: false }))
	}
	const permissionResult = resolvePermissionsModeForSelectedModel({
		model: nextModel,
		currentPermissionsMode: props.permissionsMode ?? 'default',
		autoMode: nextCapabilities.autoMode,
	})
	if (permissionResult.changed && permissionResult.nextPermissionsMode !== 'bypass') {
		next = next.emit(Events.PickedPermissionMode({ mode: permissionResult.nextPermissionsMode }))
	}
	return next
}

// `handleSubmitOrInterrupt`.
const submitOrInterruptStep = ($: Context): Step => {
	const d = derive($.props, $.model)
	const step = $.evolve({})
	if (!d.canEditPrompt || d.isHostOffline) {
		return step
	}
	if (d.isRunning || (d.isNeedsApproval && !d.hasText)) {
		if (d.hasText && d.canQueue) {
			return step.run(CaptureSubmission.make({ purpose: 'queue', editor: $.model.editor, text: d.text.trim() }))
		}
		if (!d.canInterrupt) {
			return step
		}
		if (d.hasText) {
			const interrupted = step.emit(Events.RequestedInterrupt({ message: d.text.trim() }))
			return blurStep(
				$,
				$.props.keepTextOnInterrupt === true ? interrupted : clearComposerStep($, d, interrupted),
			)
		}
		return blurStep($, step.emit(Events.RequestedInterrupt({})))
	}
	if (d.submitDisabled) {
		return blurStep($, step)
	}
	return step.run(CaptureSubmission.make({ purpose: 'submit', editor: $.model.editor, text: d.text.trim() }))
}

// `handleInterruptAndSend`.
const interruptAndSendStep = ($: Context): Step => {
	const d = derive($.props, $.model)
	const step = $.evolve({})
	if (!d.canEditPrompt || d.isHostOffline || !d.canInterrupt) {
		return step
	}
	const interrupted = step.emit(Events.RequestedInterrupt({ message: d.text.trim() }))
	return blurStep($, $.props.keepTextOnInterrupt === true ? interrupted : clearComposerStep($, d, interrupted))
}

// `handleForkSubmit`.
const forkSubmitStep = ($: Context): Step => {
	const d = derive($.props, $.model)
	const step = $.evolve({})
	if (!$.props.canManageSession || !d.canEditPrompt || !d.hasText) {
		return step
	}
	return blurStep($, clearComposerStep($, d, step.emit(Events.RequestedForkConfirm({ text: d.text.trim() }))))
}

// `handleDenySubmit`.
const denySubmitStep = ($: Context): Step => {
	const d = derive($.props, $.model)
	const step = $.evolve({})
	if (!d.canEditPrompt || d.isHostOffline || !d.hasText || d.isDenySubmitting) {
		return step
	}
	return blurStep($, clearComposerStep($, d, step.emit(Events.RequestedSubmitDeny({ message: d.text.trim() }))))
}

// What the editor's `onSubmit` was: the denial, the fork, or the plain submit.
const editorSubmitStep = ($: Context): Step => {
	if ($.props.isDenying === true) {
		return denySubmitStep($)
	}
	return $.props.isForkMode === true ? forkSubmitStep($) : submitOrInterruptStep($)
}

// `handleToggleBypass`.
const toggleBypassStep = ($: Context): Step => {
	const d = derive($.props, $.model)
	if (!d.canEditPrompt) {
		return $.evolve({})
	}
	if (d.isControlled) {
		return $.evolve({}).emit(Events.RequestedToggleBypass())
	}
	return $.evolve({ internalBypassEnabled: !$.model.internalBypassEnabled })
}

const submittedComment = ($: Context, text: string): Step => {
	const d = derive($.props, $.model)
	return $.evolve({}).emit(Events.RequestedSubmit({ text, model: d.model, permissionsMode: d.permissionsModeToSend }))
}

// ===== Streams =====

const readDismissedUsageWindows = (): DismissedUsageWindows => {
	try {
		const raw = window.localStorage.getItem(USAGE_LIMIT_NOTICE_DISMISSED_KEY)
		return raw ? JSON.parse(raw) : {}
	} catch {
		return {}
	}
}

// What `useFileMentionSuggestion` built with `useMemo` on `enabled`: it is made where its handlers can send messages.
const fileMentionSuggestionStream = (enabled: boolean, keyHandle: FileMentionKeyHandle): Stream.Stream<Message> =>
	Stream.callback<Message>((queue) =>
		Effect.sync(() => {
			const send = (message: Message) => {
				Queue.offerUnsafe(queue, message)
			}
			send(
				Message.CreatedFileMentionSuggestion({
					suggestion: fileMentionSuggestion(enabled, {
						started: (props) => send(Message.StartedFileMention({ props })),
						updated: (props) => send(Message.UpdatedFileMention({ props })),
						exited: () => send(Message.ExitedFileMention()),
						escaped: () => send(Message.EscapedFileMention()),
						dropdownKeyDown: (event) => keyHandle.current?.onKeyDown({ event }) ?? false,
					}),
				}),
			)
		}),
	)

// ===== The composer =====

const PURE_SLOTS = ['multiplayerPromptingControl', 'overlays'] as const

// `ContinueSessionInputPure(h, { key?, props, onEmit, slots: { multiplayerPromptingControl, overlays? } })`.
// The wired caller's `children` (extra model menu items) is the `handoff` prop; `denyRef` is `denyCommand`.
// `multiplayerPromptingControl` is the composer icon row slot; `overlays` is for top-layer dialogs that draw nothing in place.
export const ContinueSessionInputPure = Html.component({
	name: 'ContinueSessionInputPure',
	props: ContinueSessionInputPureProps,
	model: Model,
	message: Message,
	events: ContinueSessionInputPureEvents,
	slots: PURE_SLOTS,
}).make({
	init: ($) => ({
		isDragging: false,
		isFocused: false,
		effortSelectorOpen: false,
		fastModePendingEnable: false,
		fastModeAcknowledged: useSettingsStore.getState().fastModeWarningAcknowledged,
		internalModelSelectorOpen: false,
		internalBypassEnabled: false,
		sendMessageKeybinding: useSettingsStore.getState().sendMessageKeybinding,
		keybindingDisplays: readKeybindingDisplays(),
		privateContent: useDraftsStore.getState().drafts[$.props.sessionId] ?? null,
		denyContent: useApprovalStore.getState().denyContent,
		dismissedUsageWindows: readDismissedUsageWindows(),
		editor: null,
		fileMentionSuggestion: undefined,
		fileMentionOpen: false,
		fileMentionPosition: initialFileMentionPosition,
		fileMentionQuery: '',
		fileMentionProps: null,
		fileMentionKeyHandle: { current: null },
		escapeHandle: { current: null },
		isNarrow: false,
		isIterateButtonNarrow: false,
		isIterateButtonIconOnly: false,
		wasDenying: $.props.isDenying ?? false,
		handledDenyCommandId: $.props.denyCommand?.id ?? -1,
	}),
	update: {
		ChangedSendMessageKeybinding: ($, { keybinding }) => $.evolve({ sendMessageKeybinding: keybinding }),
		ChangedKeybindingDisplays: ($, { displays }) => $.evolve({ keybindingDisplays: displays }),
		ChangedFastModeAcknowledged: ($, { acknowledged }) => $.evolve({ fastModeAcknowledged: acknowledged }),
		ChangedPrivateContent: ($, { content }) => $.evolve({ privateContent: content }),
		ChangedDenyContent: ($, { content }) => $.evolve({ denyContent: content }),
		ChangedDismissedUsageWindows: ($, { dismissed }) => $.evolve({ dismissedUsageWindows: dismissed }),
		// Clear the editor when denial mode ends (covers the inline DENY button and cancel).
		SyncedDenying: ($, { isDenying }) => {
			const step = $.evolve({ wasDenying: isDenying })
			if (!$.props.sharedResponse && $.model.wasDenying && !isDenying) {
				return setContentStep($, step, null)
			}
			return step
		},
		// Syncs the text to the approval store for the inline DENY button.
		ReportedDenyContentText: ($, { text }) => $.evolve({}).emit(Events.ChangedDenyContentText({ text })),
		SyncedDenyCommand: ($, { id }) =>
			id === $.model.handledDenyCommandId ? $.evolve({}) : denySubmitStep($).evolve({ handledDenyCommandId: id }),
		CreatedFileMentionSuggestion: ($, { suggestion }) => $.evolve({ fileMentionSuggestion: suggestion }),
		StartedFileMention: ($, { props }) =>
			$.evolve({
				fileMentionProps: props,
				fileMentionQuery: props.query ?? '',
				fileMentionPosition: (position) => fileMentionPositionOf(props) ?? position,
				fileMentionOpen: true,
			}),
		UpdatedFileMention: ($, { props }) =>
			$.evolve({
				fileMentionProps: props,
				fileMentionQuery: props.query ?? '',
				fileMentionPosition: (position) => fileMentionPositionOf(props) ?? position,
			}),
		ExitedFileMention: ($) => $.evolve({ fileMentionProps: null, fileMentionOpen: false, fileMentionQuery: '' }),
		EscapedFileMention: ($) => $.evolve({ fileMentionOpen: false }),
		PickedFileMentionItem: ($, { item }) =>
			$.evolve({ fileMentionOpen: false }).run(
				CompleteFileMention.make({ props: $.model.fileMentionProps, item }),
			),
		RequestedContinueFileMentionQuery: ($, { text }) =>
			$.run(ContinueFileMention.make({ props: $.model.fileMentionProps, text })),
		CreatedEditor: ($, { editor }) => $.evolve({ editor }),
		ChangedEditorContent: ($, { value }) => setContentStep($, $.evolve({}), value),
		PressedEditorSubmit: ($) => editorSubmitStep($),
		FocusedEditor: ($) =>
			$.evolve({ isFocused: true })
				.emit(Events.Focused())
				.run(RecordPhase.make({ phase: 'editor_focus_event' })),
		BlurredEditor: ($) =>
			$.evolve({ isFocused: false })
				.emit(Events.Blurred())
				.run(RecordPhase.make({ phase: 'editor_blur_event' })),
		PastedEditorFiles: ($, { files }) => $.evolve({}).emit(Events.RequestedUploadFiles({ files })),
		ChangedIsNarrow: ($, { isNarrow }) => $.evolve({ isNarrow }),
		ChangedIsIterateButtonNarrow: ($, { isNarrow }) => $.evolve({ isIterateButtonNarrow: isNarrow }),
		ChangedIsIterateButtonIconOnly: ($, { isNarrow }) => $.evolve({ isIterateButtonIconOnly: isNarrow }),
		PressedComposerBackground: ($) => $.run(EditorAction.make({ editor: $.model.editor, action: 'focus' })),
		StartedDragging: ($) => $.evolve({ isDragging: true }),
		StoppedDragging: ($) => $.evolve({ isDragging: false }),
		DroppedFiles: ($, { files }) => $.evolve({}).emit(Events.RequestedUploadFiles({ files })),
		PressedInterruptAndSendShortcut: ($) => interruptAndSendStep($),
		EscapedForkMode: ($) => $.evolve({}).emit(Events.RequestedForkCancel()),
		ClickedSend: ($) => submitOrInterruptStep($),
		ClickedInterrupt: ($) => $.evolve({}).emit(Events.RequestedInterrupt({})),
		ClickedInterruptAndSend: ($) => interruptAndSendStep($),
		ClickedQueue: ($) => {
			const d = derive($.props, $.model)
			return $.run(CaptureSubmission.make({ purpose: 'queue', editor: $.model.editor, text: d.text.trim() }))
		},
		ClickedCancelDeny: ($) => $.evolve({}).emit(Events.RequestedCancelDeny()),
		ClickedDeny: ($) => denySubmitStep($),
		ClickedForkConfirm: ($) => forkSubmitStep($),
		ClickedForkCancel: ($) => $.evolve({}).emit(Events.RequestedForkCancel()),
		ChangedArchiveOnForkCheckbox: ($, { value }) => $.evolve({}).emit(Events.ChangedArchiveOnFork({ value })),
		ToggledBypass: ($) => toggleBypassStep($),
		PickedPermissionModeButton: ($, { mode }) =>
			derive($.props, $.model).canEditPrompt
				? $.evolve({}).emit(Events.PickedPermissionMode({ mode }))
				: $.evolve({}),
		ToggledAutoAdvance: ($) => $.evolve({}).emit(Events.RequestedToggleAutoAdvance()),
		ToggledArchive: ($) => $.evolve({}).emit(Events.RequestedToggleArchive()),
		ClickedFork: ($) => $.evolve({}).emit(Events.RequestedFork()),
		PickedFiles: ($, { files }) => $.evolve({}).emit(Events.RequestedUploadFiles({ files })),
		ClickedIterateInNewSession: ($) => $.evolve({}).emit(Events.RequestedIterateInNewSession()),
		SubmittedComments: ($, { text }) => submittedComment($, text),
		ClearedEditorForComments: ($) => clearComposerStep($, derive($.props, $.model), $.evolve({})),
		RequestedOpenModelSelector: ($) => changeModelSelectorOpenStep($, true),
		RequestedCloseModelSelector: ($) => changeModelSelectorOpenStep($, false),
		PickedModelMenuItem: ($, { value }) => {
			if (value === HANDOFF_VALUE) {
				const d = derive($.props, $.model)
				return setModelSelectorOpenStep($, d, $.evolve({}), false).emit(Events.RequestedHandoff())
			}
			return changeModelStep($, value)
		},
		RequestedOpenEffortSelector: ($) => $.evolve({ effortSelectorOpen: true }),
		RequestedCloseEffortSelector: ($) => $.evolve({ effortSelectorOpen: false }),
		PickedEffort: ($, { effort }) =>
			derive($.props, $.model).canEditPrompt
				? $.evolve({}).emit(Events.RequestedUpdateEffort({ sessionId: $.props.sessionId, effort }))
				: $.evolve({}),
		ToggledFastMode: ($, { next }) => {
			const step = $.evolve({})
			if (decideFastModeToggle($.model.fastModeAcknowledged, next) === 'warn') {
				return step.evolve({ fastModePendingEnable: true })
			}
			return derive($.props, $.model).canEditPrompt
				? step.emit(Events.RequestedUpdateFastMode({ sessionId: $.props.sessionId, fastMode: next }))
				: step
		},
		RequestedOpenChangeFastModeDialog: ($, { open }) => $.evolve({ fastModePendingEnable: open }),
		ConfirmedFastMode: ($, { dontAskAgain }) => {
			const step = dontAskAgain ? $.run(AcknowledgeFastModeWarning.make({})) : $.evolve({})
			return derive($.props, $.model).canEditPrompt
				? step
						.emit(Events.RequestedUpdateFastMode({ sessionId: $.props.sessionId, fastMode: true }))
						.evolve({ fastModePendingEnable: false })
				: step.evolve({ fastModePendingEnable: false })
		},
		ClickedLaunchDaemon: ($) => $.evolve({}).emit(Events.RequestedLaunchDaemon()),
		ClickedOpenClaudeSignIn: ($) => {
			const { claudeSignInTarget } = derive($.props, $.model)
			return claudeSignInTarget ? $.run(OpenCodingAgentSetup.make({ target: claudeSignInTarget })) : $.evolve({})
		},
		ClickedOpenCodelayerSetup: ($) => {
			const { codelayerSetupTarget } = derive($.props, $.model)
			return codelayerSetupTarget
				? $.run(OpenCodingAgentSetup.make({ target: codelayerSetupTarget }))
				: $.evolve({})
		},
		ClickedOpenDiagnostics: ($) => $.run(OpenDiagnostics.make({})),
		ClickedDismissContextWarning: ($) => $.run(HideContextWarning.make({})),
		ClickedDismissUsageNotice: ($) => {
			const { usageNotice } = derive($.props, $.model)
			return $.run(DismissUsageNotice.make({ windowKey: usageNotice.windowKey, resetsAt: usageNotice.resetsAt }))
		},
		RequestedRetrySharedResponse: ($) => $.evolve({}),
		CapturedSubmission: ($, { purpose, text, sharedSubmission }) => {
			const d = derive($.props, $.model)
			if (purpose === 'queue') {
				return blurStep(
					$,
					clearComposerStep($, d, $.evolve({}).emit(Events.RequestedQueue({ text, sharedSubmission }))),
				)
			}
			const submitted = $.evolve({})
				.emit(
					Events.RequestedSubmit({
						text,
						model: d.model,
						permissionsMode: d.permissionsModeToSend,
						sharedSubmission,
					}),
				)
				.run(FinishSubmit.make({ editor: $.model.editor, clears: !d.hasPendingApprovals && !d.sharedResponse }))
			// Clear content after submit, but NOT when entering denying mode.
			const cleared =
				!d.hasPendingApprovals && !d.sharedResponse
					? setContentStep($, submitted, null).run(RecordDraftClear.make({}))
					: submitted
			return d.hasPendingApprovals ? blurStep($, cleared) : cleared
		},
	},
	subscriptions: ({ model, props }) => {
		const d = derive(props, model)
		return [
			Subscription.make(
				'send-message-keybinding',
				zustandStream(useSettingsStore, (state) => state.sendMessageKeybinding).pipe(
					Stream.map((keybinding) => Message.ChangedSendMessageKeybinding({ keybinding })),
				),
			),
			Subscription.make(
				'keybinding-displays',
				keybindingDisplaysStream().pipe(
					Stream.map((displays) => Message.ChangedKeybindingDisplays({ displays })),
				),
			),
			Subscription.make(
				'fast-mode-acknowledged',
				fastModeWarningAcknowledgedStream().pipe(
					Stream.map((acknowledged) => Message.ChangedFastModeAcknowledged({ acknowledged })),
				),
			),
			Subscription.make('private-draft', [props.sessionId], ([sessionId]) =>
				zustandStream(useDraftsStore, (state) => state.drafts[sessionId] ?? null).pipe(
					Stream.map((content) => Message.ChangedPrivateContent({ content })),
				),
			),
			Subscription.make(
				'deny-content',
				zustandStream(useApprovalStore, (state) => state.denyContent).pipe(
					Stream.map((content) => Message.ChangedDenyContent({ content })),
				),
			),
			Subscription.make(
				'usage-limit-dismissed',
				dismissedUsageWindowsStream().pipe(
					Stream.map((dismissed) => Message.ChangedDismissedUsageWindows({ dismissed })),
				),
			),
			Subscription.make('file-mention-suggestion', [d.canPrompt && !d.isHostOffline], ([enabled]) =>
				fileMentionSuggestionStream(enabled, model.fileMentionKeyHandle),
			),
			Subscription.make('denying', [d.isDenying], ([isDenying]) =>
				Stream.make(Message.SyncedDenying({ isDenying })),
			),
			!d.sharedResponse &&
				d.isDenying &&
				Subscription.make('deny-content-text', [d.hasText ? d.text.trim() : null], ([text]) =>
					Stream.make(Message.ReportedDenyContentText({ text })),
				),
			Subscription.make('deny-command', [props.denyCommand?.id ?? -1], ([id]) =>
				Stream.make(Message.SyncedDenyCommand({ id })),
			),
		]
	},
	view: (h, model) => {
		const props = h.props
		const d = derive(props, model)
		const { sessionId, className, canManageSession, sharedResponse } = props
		const hostName = props.hostName
		const sessionModel = d.sessionModel
		const showWarning =
			(props.showContextWarning ?? true) &&
			props.contextWindowTokens != null &&
			props.contextWindowTokens >= d.contextWarningThreshold &&
			!d.isDenying
		const failedSessionMessage = FailedSessionMessage(h, d)

		const statusIndicator = d.isDenying
			? h.span
					.class('font-mono text-xs uppercase tracking-wider flex items-center gap-1.5 text-destructive')
					.children(
						Icon(h, 'MessageCircleX', MessageCircleX, { class: 'h-3 w-3' }),
						sharedResponse ? 'PRIVATE DENIAL FEEDBACK' : 'TELL CLAUDE WHAT TO DO DIFFERENTLY',
						' (',
						KeyboardShortcut(h, { size: 'xs' }).children('Esc'),
						' to cancel)',
					)
			: d.isForkMode
				? h.span
						.class(
							'font-mono text-xs uppercase tracking-wider flex items-center gap-1.5 text-[var(--terminal-accent)]',
						)
						.children(
							Icon(h, 'Split', Split, { class: 'h-3 w-3' }),
							sharedResponse ? 'PRIVATE FORK PROMPT' : 'FORK MODE',
							props.forkedFromMessage
								? h.span
										.class('normal-case tracking-normal opacity-70 italic truncate max-w-[300px]')
										.children('from "', props.forkedFromMessage, '"')
								: null,
							' (',
							KeyboardShortcut(h, { size: 'xs' }).children('Esc'),
							' to cancel)',
						)
				: h.span
						.class(
							cn(
								'font-mono text-xs uppercase tracking-wider',
								getSessionStatusClass(d.sessionStatus as SessionStatus),
							),
						)
						.children(sessionStatusLabel(d.sessionStatus, props.statusHost))

		// Model selector: the tooltip wraps a div that holds the menu and its trigger, as in `EffortSelector`.
		const filteredModels = d.models.optionsFor({ agent: props.codingAgent, provider: d.provider })
		const handoff = props.handoff
		const radioItems = filteredModels.map((option) => ({
			value: option.value,
			label: option.label,
			checked: option.value === d.model,
		}))
		const modelItems = handoff
			? [
					...radioItems,
					{
						value: HANDOFF_VALUE,
						label: `Hand off to ${handoff.targetLabel}`,
						disabled: !!handoff.blockedReason,
					},
				]
			: radioItems
		const modelSelector = DropdownMenu(h, {
			key: 'model',
			props: {
				open: d.modelSelectorOpen,
				align: 'start',
				items: modelItems,
			},
			onEmit: {
				RequestedOpen: () => Message.RequestedOpenModelSelector(),
				RequestedClose: () => Message.RequestedCloseModelSelector(),
				Picked: ({ value }) => Message.PickedModelMenuItem({ value }),
			},
			view: (menu) =>
				Tooltip(h, {
					key: 'model',
					// Radix closed the tooltip on the trigger's pointer down; the kit's stays open, so it is held closed while the menu is.
					props: { open: d.modelSelectorOpen ? false : undefined },
					view: (tooltip) =>
						TooltipDivTrigger(tooltip, h.div).children(
							DropdownMenuContent(h, menu, {
								class: 'min-w-[120px]',
								children: [
									DropdownMenuRadioGroup(h, menu).children(
										filteredModels.map((option) =>
											DropdownMenuRadioItem(h, menu, {
												value: option.value,
												checked: option.value === d.model,
												class: 'font-mono uppercase text-xs tracking-wider',
												children: [option.label],
											}),
										),
									),
									handoff ? DropdownMenuSeparator(h, menu) : null,
									handoff
										? DropdownMenuItem(h, menu, {
												value: HANDOFF_VALUE,
												class: 'flex flex-col items-start gap-0.5 py-2',
												children: [
													h.span.class('flex w-full items-center gap-2').children(
														Icon(h, 'ArrowLeftRight', ArrowLeftRight, {
															class: 'h-3.5 w-3.5 shrink-0',
														}),
														h.span.children(`Hand off to ${handoff.targetLabel}`),
														Icon(h, 'ArrowRight', ArrowRight, {
															class: 'ml-auto h-3.5 w-3.5 shrink-0 opacity-60',
														}),
													),
													h.span
														.class(
															'whitespace-nowrap pl-[1.375rem] text-xs text-muted-foreground',
														)
														.children('New session, same task and artifacts'),
												],
											})
										: null,
									handoff?.blockedReason
										? h.p
												.class('max-w-64 px-2 py-1 text-xs text-muted-foreground')
												.children(handoff.blockedReason)
										: null,
								],
							}),
							DropdownMenuTrigger(
								menu,
								Button(h, {
									variant: 'outline',
									size: 'sm',
									class: cn(
										'h-6 px-2 py-0 text-xs font-mono uppercase tracking-wider',
										'border-muted-foreground/20 transition-colors duration-200',
										d.isModelSelectorDisabled
											? 'cursor-not-allowed opacity-50'
											: 'hover:border-muted-foreground/40 hover:text-primary hover:bg-primary/10',
									),
								})
									// An explicit id keeps the kit's trigger key stable when the closure runs more than once per render.
									.attr('id', h.id('trigger'))
									.disabled(d.isModelSelectorDisabled),
								{ disabled: d.isModelSelectorDisabled },
							)
								.onMount(StopTriggerKeyPropagation())
								.children(
									d.models.labelOf({
										agent: props.codingAgent,
										provider: d.provider,
										model: d.model,
									}),
									!d.isModelSelectorDisabled
										? Icon(h, 'Pencil', Pencil, { class: 'h-3 w-3 ml-1.5 opacity-50' })
										: null,
								),
							TooltipContent(h, tooltip, {
								children: [
									d.isAgentSettingsLocked
										? h.p.children(`Change the model in ${getCodingAgentLabel(props.codingAgent)}`)
										: h.p
												.class('flex items-center gap-1')
												.children('Select model ', KeyboardShortcut(h).children('Shift+M')),
									props.resolvedModel && props.resolvedModel !== sessionModel
										? h.p
												.class('font-mono text-muted-foreground')
												.children(`running as ${props.resolvedModel}`)
										: null,
								],
							}),
						),
				}),
		})

		const launchDaemonAction =
			d.showLaunchDaemonAction && props.hasLaunchDaemon === true
				? [
						LaunchDaemonEntryPoint(h, { variant: 'outline', class: 'h-6 px-2 text-[10px]' }).on(
							'click',
							Message.ClickedLaunchDaemon(),
						),
					]
				: []

		const statusRow = h.div.class('flex flex-wrap items-center gap-2').children(
			statusIndicator,
			modelSelector,
			d.modelCapabilities.effort.supported
				? EffortSelector(h, {
						props: {
							effort: props.effort,
							levels: d.modelCapabilities.effort.levels,
							selectorOpen: d.canEditPrompt && model.effortSelectorOpen,
							contentSide: 'top',
							disabled: d.isEffortDisabled,
						},
						onEmit: {
							Picked: ({ effort }) => Message.PickedEffort({ effort }),
							RequestedOpenSelector: () => Message.RequestedOpenEffortSelector(),
							RequestedCloseSelector: () => Message.RequestedCloseEffortSelector(),
						},
					})
				: null,
			d.modelCapabilities.fastMode.supported
				? FastModeToggle(h, {
						props: { enabled: props.fastMode ?? false, disabled: d.isFastModeDisabled },
						onEmit: { Toggled: ({ next }) => Message.ToggledFastMode({ next }) },
					})
				: null,
			TokenUsageBadge(h, {
				props: {
					contextWindowTokens: props.contextWindowTokens,
					contextWindowLimit: props.contextWindowLimit,
					provider: d.provider,
					model: sessionModel,
				},
			}),
			showWarning
				? ContextWarningBanner(h, {
						key: 'context-warning',
						onDismiss: () => Message.ClickedDismissContextWarning(),
					})
				: null,
			props.showSessionCosts === true
				? SessionCostBadge(h, { props: { totalCostUsd: props.totalCostUsd, modelUsage: props.modelUsage } })
				: null,
			d.isHostOffline ? HostOfflineBadge(h, { key: 'host-offline', hostName, action: launchDaemonAction }) : null,
			(props.isHostStarting ?? false)
				? HostReturningBadge(h, { key: 'starting', props: { hostName, state: 'starting' } })
				: null,
			(props.isHostUpdating ?? false)
				? HostReturningBadge(h, { key: 'updating', props: { hostName, state: 'updating' } })
				: null,
			!d.isDenying && !d.isHostOffline
				? UsageLimitBadge(h, { props: { limits: d.usageNotice.limits, hostName } })
				: null,
			// Error Message Display - hidden in denial mode
			!d.isDenying && d.sessionStatus === 'lost' && d.displayErrorMessage
				? h.span
						.class('font-mono text-xs uppercase tracking-wider text-[var(--terminal-warning)] break-words')
						.children(d.displayErrorMessage)
				: null,
			!d.isDenying && d.sessionStatus === 'failed' ? failedSessionMessage : null,
		)

		const mentionPosition = model.fileMentionPosition
		const mentionStyle = {
			top: mentionPosition.direction === 'up' ? 'auto' : `${mentionPosition.top}px`,
			bottom: mentionPosition.direction === 'up' ? `${window.innerHeight - mentionPosition.top}px` : 'auto',
			left: mentionPosition.horizontal === 'left' ? `${mentionPosition.left}px` : 'auto',
			right: mentionPosition.horizontal === 'right' ? `${mentionPosition.right}px` : 'auto',
			maxWidth: `${mentionPosition.maxWidth}px`,
		}

		const actionsRow = h.div.class('flex items-center justify-between gap-2').children(
			d.isDenying
				? [
						h.div,
						h.div.class('flex min-w-0 items-center gap-2').children(
							Button(h, { variant: 'outline', size: 'sm', class: 'h-auto py-0.5 px-2 text-xs' })
								.on('click', Message.ClickedCancelDeny())
								.disabled(!d.canEditPrompt || d.isDenySubmitting)
								.children('Cancel', KeyboardShortcut(h, { size: 'xs' }).children('Esc')),
							Button(h, { variant: 'destructive', size: 'sm', class: 'h-auto py-0.5 px-2 text-xs' })
								.on('click', Message.ClickedDeny())
								.disabled(!d.canEditPrompt || d.isHostOffline || !d.hasText || d.isDenySubmitting)
								.children(
									Icon(h, 'MessageCircleX', MessageCircleX, { class: 'h-3 w-3 mr-1' }),
									d.isDenySubmitting ? 'Denying...' : 'DENY',
									KeyboardShortcut(h, { size: 'xs' }).children(d.submitKey.toUpperCase()),
								),
						),
					]
				: d.isForkMode
					? [
							h.div.class('flex items-center gap-2').children(
								h.label
									.class('flex items-center gap-2 text-xs text-muted-foreground cursor-pointer')
									.children(
										Checkbox(h, {
											checked: props.archiveOnFork ?? false,
											onCheckedChange: (checked) =>
												Message.ChangedArchiveOnForkCheckbox({ value: checked === true }),
										}),
										'Archive current session',
									),
							),
							h.div.class('flex items-center gap-2').children(
								Button(h, { variant: 'outline', size: 'sm', class: 'h-auto py-0.5 px-2 text-xs' })
									.on('click', Message.ClickedForkCancel())
									.children('Cancel', KeyboardShortcut(h, { size: 'xs' }).children('Esc')),
								Button(h, { class: 'h-auto py-0.5 px-2 text-xs' })
									.on('click', Message.ClickedForkConfirm())
									.disabled(!d.hasText)
									.children(
										Icon(h, 'Split', Split, { class: 'h-3 w-3 mr-1' }),
										'Fork',
										KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(d.submitKey),
									),
							),
						]
					: [
							h.div.class('flex items-center gap-1').children(
								SessionActionButtons(h, {
									bypassEnabled: d.bypassEnabled,
									onToggleBypass: Message.ToggledBypass(),
									permissionsMode: props.permissionsMode ?? 'default',
									onPermissionModeChange: (mode) => Message.PickedPermissionModeButton({ mode }),
									codingAgent: props.codingAgent,
									showAutoAdvance: props.showAutoAdvance,
									autoAdvanceEnabled: props.autoAdvanceEnabled,
									autoAdvanceNextStepName: props.autoAdvanceNextStepName,
									onToggleAutoAdvance:
										props.showAutoAdvance === true ? Message.ToggledAutoAdvance() : undefined,
									isArchived: props.isArchived ?? false,
									sessionStatus: d.sessionStatus ?? 'unknown',
									onToggleArchive: Message.ToggledArchive(),
									showFork: props.showFork,
									onFork: props.showFork === true ? Message.ClickedFork() : undefined,
									forkDisabled: props.forkDisabled,
									promptControlsDisabled: !d.canEditPrompt,
									showOwnerControls: canManageSession,
									archiveShortcutKeys: shortcutKeycaps(model.keybindingDisplays.archive),
								}),
								d.canUseFiles && d.hasTask
									? AttachFileButton(h, {
											props: {},
											onEmit: { Picked: ({ files }) => Message.PickedFiles({ files }) },
										})
									: null,
								h.slots.multiplayerPromptingControl,
							),
							h.div.class('flex items-center gap-2').children(
								d.pendingUploadCount > 0
									? h.div.class('flex items-center gap-1.5 text-xs text-muted-foreground').children(
											Icon(h, 'LoaderCircle', LoaderCircle, {
												class: 'h-3 w-3 animate-spin',
											}),
											`Uploading ${d.pendingUploadCount} ${d.pendingUploadCount === 1 ? 'file' : 'files'}...`,
										)
									: null,
								canManageSession && d.showIterateButton && props.hasIterateAction === true
									? IterateInNewSessionButton(h, {
											props: {
												isNarrow: model.isIterateButtonNarrow,
												isIconOnly: model.isIterateButtonIconOnly,
											},
											onEmit: {
												IteratedInNewSession: () => Message.ClickedIterateInNewSession(),
											},
										})
									: null,
								d.isNeedsApproval && d.canInterrupt
									? InterruptButton(h, {
											isNarrow: model.isNarrow,
											onInterrupt: Message.ClickedInterrupt(),
											disabled: !d.canEditPrompt || d.isHostOffline,
										})
									: null,
								// Non-narrow: Interrupt + Interrupt & Send buttons
								d.canInterruptAndSend && !model.isNarrow
									? [
											InterruptButton(h, {
												isNarrow: model.isNarrow,
												onInterrupt: Message.ClickedInterrupt(),
												disabled: !d.canEditPrompt || d.isHostOffline,
											}),
											InterruptAndSendButton(h, {
												isNarrow: model.isNarrow,
												onInterruptAndSend: Message.ClickedInterruptAndSend(),
												disabled: !d.canEditPrompt || d.isHostOffline,
											}),
										]
									: null,
								h.div.attr('id', diffFeedbackDeliveryTraySlotId(sessionId)),
								!d.isRunning && !d.isTransitional
									? ArtifactCommentDeliveryControls(h, {
											sessionId,
											commentDeliveryOwner: props.commentDeliveryOwner ?? 'none',
											disabled:
												!d.canEditPrompt ||
												d.isSubmitting ||
												d.isHostOffline ||
												d.responseEditorDisabled,
											isNarrow: model.isNarrow,
											editorText: sharedResponse ? '' : d.text,
											onSubmit: (text) => Message.SubmittedComments({ text }),
											onClearEditor: () => Message.ClearedEditorForComments(),
										})
									: null,
								// Narrow: Queue split button (primary action)
								d.showNarrowQueueControls
									? QueueSplitButton(h, {
											props: {
												class: 'session-composer-primary-action',
												disabled:
													!d.canEditPrompt ||
													d.isSubmitting ||
													d.isTransitional ||
													d.isHostOffline,
											},
											onEmit: {
												RequestedQueue: () => Message.ClickedQueue(),
												RequestedInterrupt: () => Message.ClickedInterrupt(),
												RequestedInterruptAndSend: () => Message.ClickedInterruptAndSend(),
											},
										})
									: null,
								// Non-narrow: Send/Queue button (primary action)
								!d.showNarrowQueueControls
									? Button(h, {
											variant: d.isRunning && !d.hasText ? 'destructive' : 'default',
											class: 'session-composer-primary-action h-auto py-0.5 px-2 text-xs',
										})
											.on('click', Message.ClickedSend())
											.attr('aria-label', buttonTextOf(d, props))
											.disabled(
												!d.canEditPrompt ||
													d.isSubmitting ||
													d.isTransitional ||
													d.isHostOffline ||
													d.responseEditorDisabled ||
													(!d.isRunning && !d.hasText),
											)
											.children(
												d.isRunning && !d.hasText
													? Icon(h, 'OctagonX', OctagonX, {
															class: 'session-composer-primary-action-icon h-3.5 w-3.5 mr-1',
														})
													: Icon(h, 'Send', Send, {
															class: 'session-composer-primary-action-icon h-3.5 w-3.5 mr-1',
														}),
												h.span
													.class('session-composer-primary-action-label')
													.children(buttonTextOf(d, props)),
												KeyboardShortcut(h, {
													size: 'xs',
													class: 'session-composer-primary-action-shortcut ml-1',
												}).children(d.sendKey),
											)
									: null,
							),
						],
		)

		return h.div
			.attrs({ 'data-session-composer': 'true', 'data-focus-area': FOCUSED_AREAS.MAIN })
			.class(
				cn(
					// Transparent border keeps layout stable for the dragging border below
					'@container border border-transparent bg-accent/5 rounded-lg py-2 px-2 relative',
					model.isDragging && 'border-dashed border-[var(--terminal-accent)]',
					className,
				),
			)
			.onMount(
				TrackComposer({
					canPrompt: d.canPrompt,
					canEditPrompt: d.canEditPrompt,
					isHostOffline: d.isHostOffline,
					hasTask: d.hasTask,
					isForkMode: d.isForkMode,
					canInterruptAndSendShortcut: d.canInterruptAndSend,
					editor: model.editor,
					contentMode: d.contentMode,
					canClear: d.canEditPrompt,
					sharedDocument: sharedResponse?.binding.document,
					canInsert:
						d.canEditPrompt &&
						!d.isHostOffline &&
						!d.isSubmitting &&
						!d.isDenySubmitting &&
						!d.responseEditorDisabled,
					editorRef: props.editorRef,
					escapeHandle: model.escapeHandle,
				}).pipe(Mount.map((message) => message)),
			)
			.children(
				model.isDragging
					? h.div
							.class(
								'absolute inset-0 z-10 flex items-center justify-center rounded-lg bg-[color-mix(in_srgb,var(--terminal-accent)_10%,transparent)] pointer-events-none',
							)
							.children(
								h.span
									.class('text-[var(--terminal-accent)] font-mono text-sm uppercase tracking-wider')
									.children('Drop files here'),
							)
					: null,
				h.div.class(cn('border-l-2 pl-2 pr-2 space-y-2 transition-colors', borderColorOf(d, model))).children(
					statusRow,
					d.usageNotice.show
						? UsageLimitNotice(h, {
								limits: d.usageNotice.limits,
								hostName,
								parked: d.isWaitingForUsageLimit,
								onDismiss: () => Message.ClickedDismissUsageNotice(),
							})
						: null,
					SharedResponseNotice(h, {
						props: {
							status: d.contentMode === 'shared' ? sharedResponse?.status : undefined,
							canRetry: sharedResponse?.retry !== undefined,
							privateContent: model.privateContent,
							editor: model.editor,
							disabled: d.isResponseEditorDisabled,
						},
						onEmit: { RequestedRetry: () => Message.RequestedRetrySharedResponse() },
					}),
					RichTextEditor(h, {
						key: d.contentMode,
						props: editorPropsOf(props, model, d),
						onEmit: {
							Changed: ({ value }) => Message.ChangedEditorContent({ value }),
							RequestedSubmit: () => Message.PressedEditorSubmit(),
							Focused: () => Message.FocusedEditor(),
							Blurred: () => Message.BlurredEditor(),
							PastedFiles: ({ files }) => Message.PastedEditorFiles({ files }),
							Created: ({ editor }) => Message.CreatedEditor({ editor }),
						},
					}),
					d.canUseFiles && model.fileMentionOpen
						? // The mention list is drawn in place, in the top layer, where React portalled it to the body.
							h.div
								.popover('manual', true)
								.class(
									cn(
										'ui-portal fixed z-50 bg-popover border rounded-md shadow-lg m-0 p-0 overflow-visible',
										FILE_DROP_WIDTH_CLASS,
									),
								)
								.style(mentionStyle)
								.children(
									FileMentionDropdown(h, {
										props: {
											query: model.fileMentionQuery,
											taskId: d.taskId,
											workingDirectory: props.workingDirectory ?? null,
											isHostOffline: d.isHostOffline,
											canContinueQuery: true,
											keyHandle: model.fileMentionKeyHandle,
										},
										onEmit: {
											Picked: ({ id, label, isDirectory, isArtifact }) =>
												Message.PickedFileMentionItem({
													item: { id, label, isDirectory, isArtifact },
												}),
											RequestedContinueQuery: ({ text }) =>
												Message.RequestedContinueFileMentionQuery({ text }),
										},
									}),
								)
						: null,
					actionsRow,
				),
				FastModeWarningDialog(h, {
					props: { open: d.canEditPrompt && model.fastModePendingEnable },
					onEmit: {
						RequestedOpenChange: ({ open }) => Message.RequestedOpenChangeFastModeDialog({ open }),
						Confirmed: ({ dontAskAgain }) => Message.ConfirmedFastMode({ dontAskAgain }),
					},
				}),
				h.slots.overlays,
			)
	},
})

// Determine border color based on mode.
const borderColorOf = (d: Derived, model: Model): string => {
	if (d.isDenying) {
		return model.isFocused ? 'border-[var(--terminal-error)]' : 'border-[var(--terminal-error)]/50'
	}
	if (d.isForkMode) {
		return 'border-[var(--terminal-accent)]'
	}
	return model.isFocused ? 'border-[var(--terminal-accent)]' : 'border-transparent'
}

// `getButtonText`.
const buttonTextOf = (d: Derived, props: Props): string => {
	if (d.isSubmitting) {
		return 'Sending...'
	}
	if (d.isTransitional) {
		return 'Waiting...'
	}
	if (props.isArchived && d.isRunning) {
		return 'Interrupt & Unarchive'
	}
	if (props.isArchived) {
		return 'Send & Unarchive'
	}
	if (d.isRunning && !d.hasText) {
		return 'Interrupt'
	}
	if (d.isRunning && d.hasText && !d.canQueue) {
		return 'Interrupt & Send'
	}
	if (d.isRunning && d.hasText && d.canQueue) {
		return 'Queue'
	}
	return 'Send'
}

// The RichTextEditor's props: the collaborative document, or the local value, as the `binding` spread did.
const editorPropsOf = (props: Props, model: Model, d: Derived) => {
	const sharedBinding = !d.privateMode && props.sharedResponse ? props.sharedResponse.binding : undefined
	const common = {
		autoFocus: d.canEditPrompt ? getContinueEditorAutoFocus() : undefined,
		class: 'max-h-[25vh]',
		placeholder: getResponseEditorPlaceholder(d.isDenying, d.isForkMode, model.isFocused),
		disabled: d.isResponseEditorDisabled,
		submittable: true,
		submitShortcut: model.sendMessageKeybinding,
		onEscape: () => model.escapeHandle.current?.() ?? false,
		slashCommands: props.slashCommands ?? RESPONSE_SLASH_COMMANDS,
		showSkillsHint: props.codingAgent === 'claude' || props.codingAgent === 'claude-code',
		fileMentionSuggestion: model.fileMentionSuggestion,
		acceptsFilePaste: d.canUseFiles && d.hasTask,
	}
	if (sharedBinding) {
		return {
			...common,
			mode: 'collaborative' as const,
			document: sharedBinding.document,
			fragment: sharedBinding.fragment,
			awareness: sharedBinding.awareness,
			localUser: sharedBinding.localUser,
			identities: sharedBinding.identities,
		}
	}
	return { ...common, mode: 'local' as const, value: d.content }
}

// `getFailedSessionMessage`: a link-styled button, or the plain message.
const FailedSessionMessage = (h: Html.H<Message>, d: Derived) => {
	const message = d.displayErrorMessage
	if (!message) {
		return null
	}
	if (d.claudeSignInTarget) {
		return Button(h, {
			variant: 'link',
			class: 'font-mono text-xs text-[var(--terminal-error)] truncate hover:underline cursor-pointer h-auto p-0',
		})
			.on('click', Message.ClickedOpenClaudeSignIn())
			.children('Claude needs you to sign in. Sign in to Claude')
	}
	if (d.codelayerAuthRemediationLabel && d.codelayerSetupTarget) {
		return Button(h, {
			variant: 'link',
			class: 'font-mono text-xs text-[var(--terminal-error)] truncate hover:underline cursor-pointer h-auto p-0',
		})
			.on('click', Message.ClickedOpenCodelayerSetup())
			.children(`Codex needs ${d.codelayerAuthRemediationLabel} auth. Set up Codex`)
	}
	if (d.isClaudeCodeSessionIdFailure) {
		return h.span.class('font-mono text-xs text-[var(--terminal-error)] truncate').children(message)
	}
	if (message.toLowerCase().includes('could not locate the claude code binary')) {
		return Button(h, {
			variant: 'link',
			class: 'font-mono text-xs uppercase tracking-wider text-[var(--terminal-error)] truncate hover:underline cursor-pointer h-auto p-0',
		})
			.on('click', Message.ClickedOpenDiagnostics())
			.children(`${message}: Show Diagnostics`)
	}
	return h.span
		.class('font-mono text-xs uppercase tracking-wider text-[var(--terminal-error)] truncate')
		.children(message)
}

// ===== The shared response notice =====

export const SharedResponseNoticeProps = Schema.Struct({
	status: Schema.optional(Schema.Literals(['connected', 'view-only', 'access-lost', 'reconnecting', 'connecting'])),
	/** `retry` was given. */
	canRetry: Schema.Boolean,
	privateContent: Schema.NullOr(opaque<Content>()),
	/** `editorRef.current?.editor`. */
	editor: Schema.NullOr(opaque<Editor>()),
	disabled: Schema.Boolean,
})

export const SharedResponseNoticeEvents = UiSchema.TaggedEnum({ RequestedRetry: {} })

const SharedResponseNoticeMessage = UiSchema.TaggedEnum({
	ClickedRetry: {},
	ClickedCopyLocalText: {},
	ClickedInsertPrivateText: {},
	SucceededCopyText: {},
	FailedCopyText: {},
})

type SharedResponseNoticeMessage = typeof SharedResponseNoticeMessage.Type

const CopyLocalText = Command.make(
	'app/continueSessionInput/CopyLocalText',
	{ args: { editor: Schema.NullOr(opaque<Editor>()) } },
	({ editor }) => {
		const content = editor?.getJSON()
		const copied: Effect.Effect<SharedResponseNoticeMessage | Component.Noop> = content
			? Effect.tryPromise(() => copyAsyncTextToClipboard(Promise.resolve(getTextFromContent(content)))).pipe(
					Effect.match({
						onSuccess: (): SharedResponseNoticeMessage => SharedResponseNoticeMessage.SucceededCopyText(),
						onFailure: (): SharedResponseNoticeMessage => SharedResponseNoticeMessage.FailedCopyText(),
					}),
				)
			: Effect.succeed(Component.noop)
		return copied
	},
)

const InsertPrivateText = Command.make(
	'app/continueSessionInput/InsertPrivateText',
	{
		args: {
			editor: Schema.NullOr(opaque<Editor>()),
			privateContent: Schema.NullOr(opaque<Content>()),
			disabled: Schema.Boolean,
		},
	},
	({ editor, privateContent, disabled }) =>
		Effect.sync(() => {
			if (disabled || !editor?.isEditable || !privateContent) {
				return Component.noop
			}
			const insertion =
				typeof privateContent === 'string' || Array.isArray(privateContent)
					? privateContent
					: (privateContent.content ?? [])
			editor.chain().focus('end').insertContent(insertion).run()
			return Component.noop
		}),
)

export const SharedResponseNotice = Html.component({
	name: 'SharedResponseNotice',
	props: SharedResponseNoticeProps,
	model: Schema.Struct({ copyStatus: Schema.String }),
	message: SharedResponseNoticeMessage,
	events: SharedResponseNoticeEvents,
}).make({
	init: () => ({ copyStatus: '' }),
	update: {
		ClickedRetry: ($) => ($.props.canRetry ? $.emit(SharedResponseNoticeEvents.RequestedRetry()) : $.model),
		ClickedCopyLocalText: ($) => $.run(CopyLocalText.make({ editor: $.props.editor })),
		ClickedInsertPrivateText: ($) =>
			$.run(
				InsertPrivateText.make({
					editor: $.props.editor,
					privateContent: $.props.privateContent,
					disabled: $.props.disabled,
				}),
			),
		SucceededCopyText: ($) => $.evolve({ copyStatus: 'Copied' }),
		FailedCopyText: ($) => $.evolve({ copyStatus: 'Could not copy text' }),
	},
	view: (h, model) => {
		const { status, privateContent, disabled } = h.props
		const hasPrivateText = Boolean(getTextFromContent(privateContent).trim())
		if (!status || (status === 'connected' && !hasPrivateText)) {
			return h.text('')
		}
		return h.div
			.class('font-mono text-xs text-muted-foreground')
			.children(
				status !== 'connected'
					? h.span.attr('role', 'status').children(getSharedResponseStatusLabel(status))
					: null,
				status === 'reconnecting'
					? [
							Button(h, { variant: 'outline', size: 'sm', class: 'ml-2 h-6 text-xs' })
								.on('click', SharedResponseNoticeMessage.ClickedRetry())
								.children('Retry'),
							Button(h, { variant: 'outline', size: 'sm', class: 'ml-2 h-6 text-xs' })
								.on('click', SharedResponseNoticeMessage.ClickedCopyLocalText())
								.children('Copy local text'),
							model.copyStatus
								? h.span.attrs({ role: 'status' }).class('ml-2').children(model.copyStatus)
								: null,
						]
					: null,
				hasPrivateText
					? Button(h, { variant: 'outline', size: 'sm', class: 'ml-2 h-6 text-xs' })
							.disabled(disabled)
							.on('click', SharedResponseNoticeMessage.ClickedInsertPrivateText())
							.children('Insert private text')
					: null,
			)
	},
})

// ===== Comment delivery =====

// `ArtifactCommentDeliveryControls` drew a fragment: the tray slot, then the legacy split button. It returns the children.
export const ArtifactCommentDeliveryControls = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly sessionId: string
		readonly commentDeliveryOwner: NonNullable<ArtifactViewerMode['commentDeliveryOwner']>
		readonly disabled: boolean
		readonly isNarrow: boolean
		readonly editorText: string
		readonly onSubmit: (text: string) => NoInfer<Msg>
		readonly onClearEditor: () => NoInfer<Msg>
	},
) => [
	h.div
		.attrs({
			id: artifactCommentDeliveryTraySlotId(input.sessionId),
			'data-comment-delivery-owner': input.commentDeliveryOwner,
		})
		.class('session-composer-artifact-delivery min-w-0'),
	input.commentDeliveryOwner === 'legacy'
		? SendCommentsSplitButton(h, {
				props: {
					class: 'session-composer-comment-delivery',
					disabled: input.disabled,
					isNarrow: input.isNarrow,
					hidden: false,
					editorText: input.editorText,
				},
				onEmit: {
					RequestedSubmit: ({ text }) => input.onSubmit(text),
					RequestedClearEditor: () => input.onClearEditor(),
				},
			})
		: null,
]

// ===== The wired composer =====

// What `useSessionDetail()` gave the React component comes in as `detail`; its callbacks run in `RunDetailAction`.
export const ContinueSessionInputProps = Schema.Struct({
	className: Schema.optional(Schema.String),
	collaborationOptions: Schema.optional(opaque<SharedResponseOptions>()),
	detail: opaque<SessionDetailContextValue>(),
	// `useSessionUiStore`'s store: `SessionUiStoreProvider` made it, and it has no bridge key.
	sessionUiStore: SessionUiStoreSchema,
})
type WiredProps = typeof ContinueSessionInputProps.Type

const sessionRowsStream = (sessionId: string) =>
	syncLiveQueryStream((q, { sessionsCollection }) =>
		q
			.from({ sessions: sessionsCollection })
			.where(({ sessions }) => eq(sessions.id, sessionId))
			.select(({ sessions }) => ({
				task_id: sessions.task_id,
				working_directory: sessions.working_directory,
				effort: sessions.effort,
				fast_mode: sessions.fast_mode,
			})),
	)
type SessionRows = Stream.Success<ReturnType<typeof sessionRowsStream>>

const taskRowsStream = (taskId: string | null) =>
	syncLiveQueryStream((q, { tasksCollection }) =>
		taskId
			? q
					.from({ tasks: tasksCollection })
					.where(({ tasks }) => eq(tasks.id, taskId))
					.select(({ tasks }) => ({ slug: tasks.slug }))
			: undefined,
	)
type TaskRows = Stream.Success<ReturnType<typeof taskRowsStream>>

type SlashCommandRows = Stream.Success<ReturnType<typeof agentSlashCommandRowsStream>>

const WiredModel = Schema.Struct({
	members: opaque<OrgMembersState>(),
	modelSelectorOpen: Schema.Boolean,
	denyingApproval: Schema.NullOr(opaque<{ id: string; toolName: string }>()),
	sessionRows: Schema.NullOr(opaque<SessionRows>()),
	taskRows: Schema.NullOr(opaque<TaskRows>()),
	taskArtifacts: opaque<TaskArtifact[]>(),
	pendingUploadCount: Schema.Number,
	reservedFileNames: opaque<ReadonlyMap<string, ReadonlyArray<string>>>(),
	user: opaque<UserInfoState>(),
	showSessionCosts: Schema.Boolean,
	showContextWarning: Schema.Boolean,
	setupHost: Schema.NullOr(opaque<CodingAgentSetupHost>()),
	discoveryEnabled: Schema.Boolean,
	slashCommandRows: Schema.NullOr(opaque<SlashCommandRows>()),
	settledWorkspacePath: Schema.String,
	models: opaque<ModelRegistry>(),
	handoffOpen: Schema.Boolean,
	handoffPending: Schema.Boolean,
	// The collaboration of the key it was made for; a value of another key is not shown.
	collaboration: Schema.NullOr(Schema.Struct({ key: Schema.String, value: opaque<ResponseEditorCollaboration>() })),
})
type WiredModel = typeof WiredModel.Type

const SubmitParams = Schema.Struct({
	text: Schema.String,
	model: opaque<ModelType>(),
	permissionsMode: opaque<PermissionsMode>(),
	sharedSubmission: Schema.optional(opaque<ResponseEditorSubmission>()),
})

const WiredMessage = UiSchema.TaggedEnum({
	ChangedOrgMembers: { members: opaque<OrgMembersState>() },
	ChangedModelSelectorOpen: { open: Schema.Boolean },
	ChangedDenyingApproval: { denyingApproval: Schema.NullOr(opaque<{ id: string; toolName: string }>()) },
	ChangedSessionRows: { read: opaque<SessionRows>() },
	ChangedTaskRows: { read: opaque<TaskRows>() },
	ChangedTaskArtifacts: { artifacts: opaque<TaskArtifact[]>() },
	ChangedUser: { user: opaque<UserInfoState>() },
	ChangedShowSessionCosts: { show: Schema.Boolean },
	ChangedShowContextWarning: { show: Schema.Boolean },
	ChangedSetupHost: { host: Schema.NullOr(opaque<CodingAgentSetupHost>()) },
	ChangedDiscoveryEnabled: { enabled: Schema.Boolean },
	ChangedSlashCommandRows: { read: opaque<SlashCommandRows>() },
	SettledWorkspacePath: { path: Schema.String },
	ChangedModels: { models: opaque<ModelRegistry>() },
	ChangedCollaboration: { key: Schema.String, value: opaque<ResponseEditorCollaboration>() },
	CompletedUploadFile: { outcome: opaque<UploadOutcome>() },
	CompletedHandoffSession: { newSessionId: Schema.NullOr(Schema.String) },
	// The composer's events
	RequestedSubmitComposer: SubmitParams.fields,
	RequestedInterruptComposer: { message: Schema.optional(Schema.String) },
	RequestedQueueComposer: {
		text: Schema.String,
		sharedSubmission: Schema.optional(opaque<ResponseEditorSubmission>()),
	},
	ChangedForkContentComposer: { content: Schema.NullOr(opaque<Content>()) },
	FocusedComposer: {},
	BlurredComposer: {},
	RequestedToggleBypassComposer: {},
	PickedPermissionModeComposer: { mode: opaque<PermissionsModeNoBypass>() },
	RequestedToggleAutoAdvanceComposer: {},
	RequestedToggleArchiveComposer: {},
	RequestedForkComposer: {},
	RequestedChangeModelSelectorOpenComposer: { open: Schema.Boolean },
	RequestedLaunchDaemonComposer: {},
	RequestedCancelDenyComposer: {},
	RequestedSubmitDenyComposer: { message: Schema.String },
	ChangedDenyContentTextComposer: { text: Schema.NullOr(Schema.String) },
	RequestedIterateInNewSessionComposer: {},
	ChangedArchiveOnForkComposer: { value: Schema.Boolean },
	RequestedForkConfirmComposer: { text: Schema.String },
	RequestedForkCancelComposer: {},
	RequestedUploadFilesComposer: { files: Files },
	RequestedUpdateModelComposer: { sessionId: Schema.String, model: Schema.String },
	RequestedUpdateEffortComposer: { sessionId: Schema.String, effort: Schema.NullOr(Schema.String) },
	RequestedUpdateFastModeComposer: { sessionId: Schema.String, fastMode: Schema.NullOr(Schema.Boolean) },
	RequestedHandoffComposer: {},
	// The handoff dialog and the multiplayer control
	RequestedCloseHandoffDialog: {},
	ConfirmedHandoffDialog: { model: Schema.String, includeToolCalls: Schema.Boolean },
	RequestedOpenMultiplayerPrompting: {},
	RequestedCloseMultiplayerPrompting: {},
})
type WiredMessage = typeof WiredMessage.Type
type WiredContext = Component.Update<WiredModel, WiredMessage, never, WiredProps>

// A callback of the session detail (`handleSubmitWithApprovalCheck`, `fork.handleForkCancel`...): React state setters and
// refs the provider owns, so they run in a Command.
const RunDetailAction = Command.make(
	'app/continueSessionInput/RunDetailAction',
	{ args: { run: opaque<() => void>() } },
	({ run }) =>
		Effect.sync(() => {
			run()
			return Component.noop
		}),
)

// `handleDenySubmit`.
const SubmitDeny = Command.make(
	'app/continueSessionInput/SubmitDeny',
	{ args: { message: Schema.String, jumpToBottom: opaque<() => void>() } },
	({ message, jumpToBottom }) =>
		Effect.suspend(() => {
			const current = useApprovalStore.getState().denyingApproval
			if (!current) {
				return Effect.succeed(Component.noop)
			}
			useApprovalStore.getState().cancelDeny()
			jumpToBottom()
			return deny(current.id, message).pipe(
				Effect.catch((error) => Effect.logError('Could not deny the approval', error)),
				Effect.as(Component.noop),
			)
		}),
)

const CancelDeny = Command.make('app/continueSessionInput/CancelDeny', { args: {} }, () =>
	Effect.sync(() => {
		useApprovalStore.getState().cancelDeny()
		return Component.noop
	}),
)

const SetDenyFeedbackText = Command.make(
	'app/continueSessionInput/SetDenyFeedbackText',
	{ args: { text: Schema.NullOr(Schema.String) } },
	({ text }) =>
		Effect.sync(() => {
			useApprovalStore.getState().setDenyFeedbackText(text)
			return Component.noop
		}),
)

const SetModelSelectorOpen = Command.make(
	'app/continueSessionInput/SetModelSelectorOpen',
	{ args: { store: SessionUiStoreSchema, open: Schema.Boolean } },
	({ store, open }) =>
		Effect.sync(() => {
			store.getState().setModelSelectorOpen(open)
			return Component.noop
		}),
)

// `onQueue`.
const QueueMessage = Command.make(
	'app/continueSessionInput/QueueMessage',
	{
		args: {
			sessionId: Schema.String,
			text: Schema.String,
			sharedSubmission: Schema.optional(opaque<ResponseEditorSubmission>()),
			continueV2: opaque<SessionDetailContextValue['sessionActions']['continueV2']>(),
		},
	},
	({ sessionId, text, sharedSubmission, continueV2 }) =>
		Effect.sync(() => {
			continueV2({
				sessionId,
				messageId: uuidv7(),
				eventId: uuidv7(),
				text,
				intent: 'queue',
				sharedSubmission,
			})
			return Component.noop
		}),
)

const UpdateSession = Command.make(
	'app/continueSessionInput/UpdateSession',
	{
		args: {
			user: opaque<UserInfoState>(),
			sessionId: Schema.String,
			update: Schema.Union([
				Schema.Struct({ field: Schema.Literal('model'), model: Schema.String }),
				Schema.Struct({ field: Schema.Literal('effort'), effort: Schema.NullOr(Schema.String) }),
				Schema.Struct({ field: Schema.Literal('fastMode'), fastMode: Schema.NullOr(Schema.Boolean) }),
			]),
		},
	},
	({ user, sessionId, update }) =>
		Effect.sync(() => {
			const actions = sessionActions(user)
			if (update.field === 'model') {
				actions.updateSessionModel({ sessionId, model: update.model })
			} else if (update.field === 'effort') {
				actions.updateSessionEffort({ sessionId, effort: update.effort })
			} else {
				actions.updateSessionFastMode({ sessionId, fastMode: update.fastMode })
			}
			return Component.noop
		}),
)

// One upload of `useFileUpload`; it never fails.
const UploadFile = Command.make(
	'app/continueSessionInput/UploadFile',
	{
		args: {
			taskId: Schema.String,
			taskSlug: Schema.String,
			editorRef: opaque<NonNullable<UseFileUploadOptions['editorRef']>>(),
			file: Schema.instanceOf(File),
			fileName: Schema.String,
		},
	},
	({ taskId, taskSlug, editorRef, file, fileName }) =>
		uploadFile({ taskId, taskSlug, editorRef, file, fileName }).pipe(
			Effect.map((outcome) => WiredMessage.CompletedUploadFile({ outcome })),
		),
)

const HandoffSession = Command.make(
	'app/continueSessionInput/HandoffSession',
	{
		args: {
			user: opaque<UserInfoState>(),
			request: opaque<Parameters<typeof handoffSessionToTarget>[1]>(),
		},
	},
	({ user, request }) =>
		handoffSessionToTarget(user, request).pipe(
			Effect.map((newSessionId) => WiredMessage.CompletedHandoffSession({ newSessionId })),
		),
)

const OpenHandedOffSession = Command.make(
	'app/continueSessionInput/OpenHandedOffSession',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) => openHandedOffSession(sessionId).pipe(Effect.as(Component.noop)),
)

// Denial mode can start from a row or hotkey. This surface owns the editor, so it also owns the store subscription that
// focuses it: now if a denial is under way, and ten milliseconds after each new one.
const focusEditorOnDenyStream = (detail: SessionDetailContextValue): Stream.Stream<never> =>
	zustandStream(useApprovalStore, (state) => state.denyingApproval).pipe(
		Stream.switchMap((denying) =>
			denying
				? Stream.fromEffect(
						Effect.sleep('10 millis').pipe(
							Effect.andThen(
								Effect.sync(() => {
									detail.continueEditorRef.current?.focus()
								}),
							),
						),
					).pipe(Stream.drain)
				: Stream.empty,
		),
	)

const collaborationKeyOf = (props: WiredProps): string => {
	const options = props.collaborationOptions
	return options
		? `${options.organizationId}:${props.detail.sessionId}:${options.memberId}:${options.contentAccess}`
		: `${props.detail.sessionId}:private`
}

const derivedOf = (props: WiredProps, model: WiredModel) => {
	const { detail } = props
	const row = model.sessionRows?.data?.[0]
	const taskId = row?.task_id ?? null
	const workingDirectory = row?.working_directory ?? null
	const taskSlug = model.taskRows?.data?.[0]?.slug ?? null
	const handoff = harnessHandoffOf({
		session: detail.session,
		canManageSession: detail.canManageSession,
		host: detail.host,
	})
	return {
		taskId,
		workingDirectory,
		taskSlug,
		effort: row?.effort ?? null,
		fastMode: row?.fast_mode ?? null,
		handoff,
		responseEditorDisabled:
			resolveSessionErrorReason(detail.session.error_reason, detail.session.error_message) === 'start_failed',
		alreadyReported:
			model.slashCommandRows?.data?.some((entry) => entry.workspace_path === model.settledWorkspacePath) ?? false,
	}
}

// `uploadFiles(files)`: gives each file a name that is free among the task's artifacts and the names already reserved.
const uploadFilesStep = ($: WiredContext, files: ReadonlyArray<File>) => {
	const derived = derivedOf($.props, $.model)
	const taskId = derived.taskId ?? ''
	const taskSlug = derived.taskSlug ?? ''
	const editorRef = $.props.detail.continueEditorRef
	const plan = planFileUploads({
		files,
		artifactFileNames: $.model.taskArtifacts.map((artifact) => artifact.file_name),
		reservedFileNames: $.model.reservedFileNames.get(taskId) ?? [],
	})
	const started = plan.uploads.filter(
		({ file }) => uploadDecision({ taskId, taskSlug, editorRef, file }) === 'upload',
	).length
	let step = $.evolve({
		reservedFileNames: (reserved) => new Map(reserved).set(taskId, plan.reservedFileNames),
		pendingUploadCount: (count) => count + started,
	})
	for (const { file, fileName } of plan.uploads) {
		step = step.run(UploadFile.make({ taskId, taskSlug, editorRef, file, fileName }))
	}
	return step
}

const runDetail = ($: WiredContext, run: (detail: SessionDetailContextValue) => void) =>
	$.run(RunDetailAction.make({ run: () => run($.props.detail) }))

const NOTICE_CLASS = 'font-mono text-xs'

// Wired version of ContinueSessionInput for the desktop session detail page. Draw it as
// `ContinueSessionInput(h, { props: { detail, sessionUiStore, className?, collaborationOptions? } })`.
// `detail` is `useSessionDetail()`, `sessionUiStore` is `useSessionUiStoreApi()` and `collaborationOptions` is
// `useSharedResponseOptions(session, canSendPrompt)`. It fills `detail.continueEditorRef` as the React component did.
export const ContinueSessionInput = Html.component({
	name: 'ContinueSessionInput',
	props: ContinueSessionInputProps,
	model: WiredModel,
	message: WiredMessage,
}).make({
	init: ($) => ({
		members: { membersMap: new Map(), isLoading: true },
		modelSelectorOpen: $.props.sessionUiStore.getState().modelSelectorOpen,
		denyingApproval: useApprovalStore.getState().denyingApproval,
		sessionRows: null,
		taskRows: null,
		taskArtifacts: [],
		pendingUploadCount: 0,
		reservedFileNames: new Map(),
		user: {
			dbOrganizationId: undefined,
			userId: undefined,
			commitTrackingEnabled: false,
			prTrackingEnabled: false,
			isLoading: true,
		},
		showSessionCosts: useSettingsStore.getState().showSessionCosts,
		showContextWarning: isContextWarningShown(useSettingsStore.getState(), 0),
		setupHost: null,
		discoveryEnabled: useSettingsStore.getState().agentCommandDiscoveryEnabled,
		slashCommandRows: null,
		settledWorkspacePath: '',
		models: BUNDLED_MODEL_REGISTRY,
		handoffOpen: false,
		handoffPending: false,
		collaboration: null,
	}),
	update: {
		ChangedOrgMembers: ($, { members }) => $.evolve({ members }),
		ChangedModelSelectorOpen: ($, { open }) => $.evolve({ modelSelectorOpen: open }),
		ChangedDenyingApproval: ($, { denyingApproval }) => $.evolve({ denyingApproval }),
		ChangedSessionRows: ($, { read }) => $.evolve({ sessionRows: read }),
		ChangedTaskRows: ($, { read }) => $.evolve({ taskRows: read }),
		ChangedTaskArtifacts: ($, { artifacts }) => $.evolve({ taskArtifacts: artifacts }),
		ChangedUser: ($, { user }) => $.evolve({ user }),
		ChangedShowSessionCosts: ($, { show }) => $.evolve({ showSessionCosts: show }),
		ChangedShowContextWarning: ($, { show }) => $.evolve({ showContextWarning: show }),
		ChangedSetupHost: ($, { host }) => $.evolve({ setupHost: host }),
		ChangedDiscoveryEnabled: ($, { enabled }) => $.evolve({ discoveryEnabled: enabled }),
		ChangedSlashCommandRows: ($, { read }) => $.evolve({ slashCommandRows: read }),
		// The debounced path is taken only while it still equals the current one.
		SettledWorkspacePath: ($, { path }) =>
			path === (derivedOf($.props, $.model).workingDirectory?.trim() ?? '')
				? $.evolve({ settledWorkspacePath: path })
				: $.evolve({}),
		ChangedModels: ($, { models }) => $.evolve({ models }),
		ChangedCollaboration: ($, { key, value }) => $.evolve({ collaboration: { key, value } }),
		CompletedUploadFile: ($, { outcome }) =>
			UploadOutcome.$match(outcome, {
				Skipped: () => $.evolve({}),
				TooLarge: () => $.evolve({}),
				Uploaded: () => $.evolve({ pendingUploadCount: (count) => count - 1 }),
				AwaitingInsertion: () => $.evolve({ pendingUploadCount: (count) => count - 1 }),
				Failed: () => $.evolve({ pendingUploadCount: (count) => count - 1 }),
			}),
		CompletedHandoffSession: ($, { newSessionId }) =>
			newSessionId === null
				? $.evolve({ handoffPending: false })
				: $.evolve({ handoffOpen: false, handoffPending: false }).run(
						OpenHandedOffSession.make({ sessionId: newSessionId }),
					),
		RequestedSubmitComposer: ($, params) => runDetail($, (detail) => detail.handleSubmitWithApprovalCheck(params)),
		RequestedInterruptComposer: ($, { message }) =>
			runDetail($, (detail) => {
				detail.sendControls.handleInterruptWithConfirmation(message)
			}),
		RequestedQueueComposer: ($, { text, sharedSubmission }) =>
			$.run(
				QueueMessage.make({
					sessionId: $.props.detail.sessionId,
					text,
					sharedSubmission,
					continueV2: $.props.detail.sessionActions.continueV2,
				}),
			),
		ChangedForkContentComposer: ($, { content }) => runDetail($, (detail) => detail.fork.setForkContent(content)),
		FocusedComposer: ($) => runDetail($, (detail) => detail.setIsEditorFocused(true)),
		BlurredComposer: ($) => runDetail($, (detail) => detail.setIsEditorFocused(false)),
		RequestedToggleBypassComposer: ($) =>
			runDetail($, (detail) => detail.permissionControls.handleBypassPermissions()),
		PickedPermissionModeComposer: ($, { mode }) =>
			runDetail($, (detail) => detail.permissionControls.handlePermissionModeChange(mode)),
		RequestedToggleAutoAdvanceComposer: ($) =>
			runDetail($, (detail) => detail.autoAdvance.handleAutoAdvanceToggle()),
		RequestedToggleArchiveComposer: ($) => runDetail($, (detail) => detail.archiveTask.handleToggleArchive()),
		RequestedForkComposer: ($) => runDetail($, (detail) => detail.fork.handleEnterForkMode()),
		RequestedChangeModelSelectorOpenComposer: ($, { open }) =>
			$.run(SetModelSelectorOpen.make({ store: $.props.sessionUiStore, open })),
		RequestedLaunchDaemonComposer: ($) => runDetail($, (detail) => detail.host.setLaunchModalOpen(true)),
		RequestedCancelDenyComposer: ($) => $.run(CancelDeny.make({})),
		RequestedSubmitDenyComposer: ($, { message }) =>
			$.run(SubmitDeny.make({ message, jumpToBottom: $.props.detail.jumpToBottom })),
		ChangedDenyContentTextComposer: ($, { text }) => $.run(SetDenyFeedbackText.make({ text })),
		RequestedIterateInNewSessionComposer: ($) =>
			runDetail($, (detail) => detail.autoAdvance.handleIterateInNewSession()),
		ChangedArchiveOnForkComposer: ($, { value }) => runDetail($, (detail) => detail.fork.setArchiveOnFork(value)),
		RequestedForkConfirmComposer: ($, { text }) => runDetail($, (detail) => detail.fork.handleForkConfirm(text)),
		RequestedForkCancelComposer: ($) => runDetail($, (detail) => detail.fork.handleForkCancel()),
		RequestedUploadFilesComposer: ($, { files }) => uploadFilesStep($, files),
		RequestedUpdateModelComposer: ($, { sessionId, model }) =>
			$.run(UpdateSession.make({ user: $.model.user, sessionId, update: { field: 'model', model } })),
		RequestedUpdateEffortComposer: ($, { sessionId, effort }) =>
			$.run(UpdateSession.make({ user: $.model.user, sessionId, update: { field: 'effort', effort } })),
		RequestedUpdateFastModeComposer: ($, { sessionId, fastMode }) =>
			$.run(UpdateSession.make({ user: $.model.user, sessionId, update: { field: 'fastMode', fastMode } })),
		RequestedHandoffComposer: ($) => $.evolve({ handoffOpen: true }),
		RequestedCloseHandoffDialog: ($) => ($.model.handoffPending ? $.evolve({}) : $.evolve({ handoffOpen: false })),
		ConfirmedHandoffDialog: ($, { model, includeToolCalls }) => {
			const { detail } = $.props
			const { target } = derivedOf($.props, $.model).handoff
			if (!target || $.model.handoffPending) {
				return $.evolve({})
			}
			return $.evolve({ handoffPending: true }).run(
				HandoffSession.make({
					user: $.model.user,
					request: { sessionId: detail.sessionId, session: detail.session, target, model, includeToolCalls },
				}),
			)
		},
		RequestedOpenMultiplayerPrompting: ($) => runDetail($, (detail) => detail.setIsMultiplayerPromptingOpen(true)),
		RequestedCloseMultiplayerPrompting: ($) =>
			runDetail($, (detail) => detail.setIsMultiplayerPromptingOpen(false)),
	},
	subscriptions: ({ model, props }) => {
		const { detail } = props
		const { session } = detail
		const derived = derivedOf(props, model)
		const options = props.collaborationOptions
		return [
			Subscription.make(
				'org-members',
				orgMembersStream().pipe(Stream.map((members) => WiredMessage.ChangedOrgMembers({ members }))),
			),
			Subscription.make('model-selector-open', [detail.sessionId], () =>
				zustandStream(props.sessionUiStore, (state) => state.modelSelectorOpen).pipe(
					Stream.map((open) => WiredMessage.ChangedModelSelectorOpen({ open })),
				),
			),
			Subscription.make(
				'denying-approval',
				zustandStream(useApprovalStore, (state) => state.denyingApproval).pipe(
					Stream.map((denyingApproval) => WiredMessage.ChangedDenyingApproval({ denyingApproval })),
				),
			),
			Subscription.make('focus-editor-on-deny', [detail.sessionId], () => focusEditorOnDenyStream(detail)),
			Subscription.make('session-rows', [detail.sessionId], ([sessionId]) =>
				sessionRowsStream(sessionId).pipe(Stream.map((read) => WiredMessage.ChangedSessionRows({ read }))),
			),
			Subscription.make('task-rows', [derived.taskId], ([taskId]) =>
				taskRowsStream(taskId).pipe(Stream.map((read) => WiredMessage.ChangedTaskRows({ read }))),
			),
			Subscription.make('task-artifacts', [derived.taskId ?? ''], ([taskId]) =>
				taskArtifactsStream(taskId).pipe(
					Stream.map((artifacts) => WiredMessage.ChangedTaskArtifacts({ artifacts })),
				),
			),
			Subscription.make(
				'user-info',
				userInfoStream().pipe(Stream.map((user) => WiredMessage.ChangedUser({ user }))),
			),
			Subscription.make(
				'show-session-costs',
				zustandStream(useSettingsStore, (state) => state.showSessionCosts).pipe(
					Stream.map((show) => WiredMessage.ChangedShowSessionCosts({ show })),
				),
			),
			Subscription.make(
				'show-context-warning',
				zustandStream(useSettingsStore, (state) => isContextWarningShown(state, Date.now())).pipe(
					Stream.map((show) => WiredMessage.ChangedShowContextWarning({ show })),
				),
			),
			Subscription.make('setup-host', [session.host_id], ([hostId]) =>
				codingAgentSetupHostStream(hostId).pipe(Stream.map((host) => WiredMessage.ChangedSetupHost({ host }))),
			),
			Subscription.make(
				'agent-command-discovery',
				agentCommandDiscoveryEnabledStream().pipe(
					Stream.map((enabled) => WiredMessage.ChangedDiscoveryEnabled({ enabled })),
				),
			),
			Subscription.make(
				'slash-command-rows',
				[session.host_id, session.coding_agent, model.discoveryEnabled],
				([hostId, agent, discoveryEnabled]) =>
					agentSlashCommandRowsStream({ hostId, agent, discoveryEnabled }).pipe(
						Stream.map((read) => WiredMessage.ChangedSlashCommandRows({ read })),
					),
			),
			// `useDebounce(workspacePath?.trim() ?? '', 500)`: a change restarts the wait.
			Subscription.make('settle-workspace-path', [derived.workingDirectory?.trim() ?? ''], ([path]) =>
				Stream.fromEffect(
					settleWorkspacePath(path).pipe(
						Effect.map((settled) => WiredMessage.SettledWorkspacePath({ path: settled })),
					),
				),
			),
			Subscription.make(
				'discover-workspace-agent-commands',
				[
					session.host_id,
					session.coding_agent,
					model.settledWorkspacePath,
					model.discoveryEnabled && (model.slashCommandRows?.isReady ?? false),
					derived.alreadyReported,
				],
				([hostId, agent, settledPath, enabled, alreadyReported]) =>
					discoverWorkspaceAgentCommandsStream({
						hostId,
						agent,
						settledWorkspacePath: settledPath,
						enabled,
						alreadyReported,
					}),
			),
			Subscription.make('host-model-registry', [session.host_id], ([hostId]) =>
				hostModelRegistryStream(hostId).pipe(Stream.map((models) => WiredMessage.ChangedModels({ models }))),
			),
			options !== undefined &&
				Subscription.make(
					'response-collaboration',
					[options.organizationId, detail.sessionId, options.memberId, options.contentAccess],
					([organizationId, sessionId, memberId, contentAccess]) =>
						responseEditorCollaborationStream(
							sharedResponseOptionsFromKey({ organizationId, sessionId, memberId, contentAccess }),
							() => detail.continueEditorRef.current?.editor,
						).pipe(
							Stream.map((value) =>
								WiredMessage.ChangedCollaboration({
									key: `${organizationId}:${sessionId}:${memberId}:${contentAccess}`,
									value,
								}),
							),
						),
				),
		]
	},
	view: (h, model) => {
		const { detail, className, collaborationOptions } = h.props
		const {
			sessionId,
			session,
			conversation,
			isReadyForInput,
			canManageSession,
			canSendPrompt,
			isMultiplayerPromptingOpen,
			selectedArtifactViewerMode,
			continueEditorRef,
			sendControls,
			autoAdvance,
			fork,
			host,
		} = detail
		const derived = derivedOf(h.props, model)
		const collaborationIdentities = resolveCollaborationIdentities(model.members.membersMap)
		const key = collaborationKeyOf(h.props)
		const collaboration = model.collaboration?.key === key ? model.collaboration.value : null
		if (collaborationOptions !== undefined) {
			if (collaboration?.status === 'access-lost') {
				return h.div.attr('role', 'status').class(NOTICE_CLASS).children('Shared response access lost')
			}
			if (!collaboration) {
				return h.div.attr('role', 'status').class(NOTICE_CLASS).children('Connecting to shared response…')
			}
		}
		const sharedResponse: SharedResponse | undefined = collaboration
			? {
					retry: () => {
						void collaboration.owner.retry()
					},
					binding: { ...collaboration.owner.binding, identities: collaborationIdentities },
					status: collaboration.status,
					content: collaboration.content,
				}
			: undefined
		const slashCommands = resolveAgentSlashCommands({
			rows: model.slashCommandRows?.data,
			discoveryEnabled: model.discoveryEnabled,
			hostId: session.host_id,
			agent: session.coding_agent,
			workspacePath: derived.workingDirectory,
			fallbackCommands: RESPONSE_SLASH_COMMANDS,
		})
		const handoff = derived.handoff
		return ContinueSessionInputPure(h, {
			key,
			props: {
				sharedResponse,
				className,
				sessionId,
				canPrompt: canSendPrompt,
				canManageSession,
				isSubmitting: sendControls.isSubmittingContinue,
				disabled: !isReadyForInput || !canSendPrompt,
				canQueue: true,
				canInterrupt: true,
				keepTextOnInterrupt: true,
				hasIterateAction: true,
				hasLaunchDaemon: true,
				editorRef: continueEditorRef,
				permissionsMode: session.permissions_mode as PermissionsMode,
				showAutoAdvance: autoAdvance.autoAdvanceConfig.show,
				autoAdvanceEnabled: autoAdvance.isAutoAdvanceEnabled,
				autoAdvanceNextStepName: autoAdvance.autoAdvanceConfig.nextStepName ?? 'research',
				isArchived: session.archived ?? false,
				sessionStatus: session.status,
				modelSelectorOpen: model.modelSelectorOpen,
				contextWindowTokens: session.context_window_tokens,
				contextWindowLimit: session.context_window_limit,
				model: session.model,
				resolvedModel: session.resolved_model,
				codingAgent: session.coding_agent,
				provider: session.provider as ProviderOption | null,
				setupHost: model.setupHost,
				models: model.models,
				totalCostUsd: session.total_cost_usd,
				modelUsage: session.model_usage,
				errorMessage: session.error_message,
				errorReason: session.error_reason,
				isHostOffline: host.isHostOffline,
				isHostStarting: host.isHostStarting,
				isHostUpdating: host.isHostUpdating,
				hostName: host.hostDisplayName,
				statusHost: host.statusHost,
				hostUsageLimits: host.usageLimits,
				canLaunchLocalDaemon: host.canLaunchLocalDaemon,
				hasPendingApprovals: conversation.hasPendingApprovals,
				isDenying: !!model.denyingApproval,
				iterateSlashCommand: autoAdvance.iterateSlashCommand,
				showFork: fork.canFork && fork.userMessageCount >= 2,
				forkDisabled: fork.isForkMode,
				isForkMode: fork.isForkMode,
				forkContent: fork.forkContent,
				archiveOnFork: fork.archiveOnFork,
				forkedFromMessage: fork.forkedFromMessage,
				commentDeliveryOwner: selectedArtifactViewerMode.commentDeliveryOwner,
				taskId: derived.taskId,
				taskSlug: derived.taskSlug,
				workingDirectory: derived.workingDirectory,
				slashCommands,
				pendingUploadCount: model.pendingUploadCount,
				responseEditorDisabled: derived.responseEditorDisabled,
				effort: derived.effort,
				fastMode: derived.fastMode,
				showSessionCosts: model.showSessionCosts,
				showContextWarning: model.showContextWarning,
				handoff: handoff.visible
					? { targetLabel: handoff.targetLabel, blockedReason: handoff.blockedReason }
					: undefined,
			},
			onEmit: {
				RequestedSubmit: ({ text, model: submitModel, permissionsMode, sharedSubmission }) =>
					WiredMessage.RequestedSubmitComposer({
						text,
						model: submitModel,
						permissionsMode,
						sharedSubmission,
					}),
				RequestedInterrupt: ({ message }) => WiredMessage.RequestedInterruptComposer({ message }),
				RequestedQueue: ({ text, sharedSubmission }) =>
					WiredMessage.RequestedQueueComposer({ text, sharedSubmission }),
				ChangedForkContent: ({ content }) => WiredMessage.ChangedForkContentComposer({ content }),
				Focused: () => WiredMessage.FocusedComposer(),
				Blurred: () => WiredMessage.BlurredComposer(),
				RequestedToggleBypass: () => WiredMessage.RequestedToggleBypassComposer(),
				PickedPermissionMode: ({ mode }) => WiredMessage.PickedPermissionModeComposer({ mode }),
				RequestedToggleAutoAdvance: () => WiredMessage.RequestedToggleAutoAdvanceComposer(),
				RequestedToggleArchive: () => WiredMessage.RequestedToggleArchiveComposer(),
				RequestedFork: () => WiredMessage.RequestedForkComposer(),
				RequestedChangeModelSelectorOpen: ({ open }) =>
					WiredMessage.RequestedChangeModelSelectorOpenComposer({ open }),
				RequestedLaunchDaemon: () => WiredMessage.RequestedLaunchDaemonComposer(),
				RequestedCancelDeny: () => WiredMessage.RequestedCancelDenyComposer(),
				RequestedSubmitDeny: ({ message }) => WiredMessage.RequestedSubmitDenyComposer({ message }),
				ChangedDenyContentText: ({ text }) => WiredMessage.ChangedDenyContentTextComposer({ text }),
				RequestedIterateInNewSession: () => WiredMessage.RequestedIterateInNewSessionComposer(),
				ChangedArchiveOnFork: ({ value }) => WiredMessage.ChangedArchiveOnForkComposer({ value }),
				RequestedForkConfirm: ({ text }) => WiredMessage.RequestedForkConfirmComposer({ text }),
				RequestedForkCancel: () => WiredMessage.RequestedForkCancelComposer(),
				RequestedUploadFiles: ({ files }) => WiredMessage.RequestedUploadFilesComposer({ files }),
				RequestedUpdateModel: ({ sessionId: updateSessionId, model: updateModel }) =>
					WiredMessage.RequestedUpdateModelComposer({ sessionId: updateSessionId, model: updateModel }),
				RequestedUpdateEffort: ({ sessionId: updateSessionId, effort }) =>
					WiredMessage.RequestedUpdateEffortComposer({ sessionId: updateSessionId, effort }),
				RequestedUpdateFastMode: ({ sessionId: updateSessionId, fastMode }) =>
					WiredMessage.RequestedUpdateFastModeComposer({ sessionId: updateSessionId, fastMode }),
				RequestedHandoff: () => WiredMessage.RequestedHandoffComposer(),
			},
			slots: {
				multiplayerPromptingControl: [
					MultiplayerPromptingControl(h, {
						key: 'status',
						props: {
							isOwner: canManageSession,
							session,
							presenceStore: collaboration?.owner.presence ?? null,
						},
						onEmit: { RequestedOpen: () => WiredMessage.RequestedOpenMultiplayerPrompting() },
					}),
					MultiplayerPromptingControlDialog(h, {
						key: 'dialog',
						props: { isOwner: canManageSession, session, open: isMultiplayerPromptingOpen },
						onEmit: { RequestedClose: () => WiredMessage.RequestedCloseMultiplayerPrompting() },
					}),
				],
				overlays: [
					HarnessHandoffDialog(h, {
						props: {
							open: model.handoffOpen,
							targetLabel: handoff.targetLabel,
							modelOptions: handoff.modelOptions,
							pending: model.handoffPending,
						},
						onEmit: {
							RequestedClose: () => WiredMessage.RequestedCloseHandoffDialog(),
							Confirmed: ({ model: handoffModel, includeToolCalls }) =>
								WiredMessage.ConfirmedHandoffDialog({ model: handoffModel, includeToolCalls }),
						},
					}),
				],
			},
		})
	},
})
