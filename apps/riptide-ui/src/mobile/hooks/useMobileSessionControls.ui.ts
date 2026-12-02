import type { Html } from '@effect/ui/html'
import { matchCodelayerAuthError } from '@humanlayer/ai/config'
import { permissionsModeSchema } from '@humanlayer/db/tables/sessions'
import { type CodingAgent, isLaunchableCodingAgent } from '@humanlayer/schemas/coding-agent'
import type { SessionModelUsage } from '@humanlayer/schemas/effect/model-usage'
import type { SessionErrorReason } from '@humanlayer/schemas/effect/session/session-error-reason'
import { ArchiveButton } from '@humanlayer/ui/components/action-buttons/archive-button.ui'
import { AttachFileButton } from '@humanlayer/ui/components/action-buttons/attach-file-button.ui'
import { AutoAdvanceButton } from '@humanlayer/ui/components/action-buttons/auto-advance-button.ui'
import { BypassButton } from '@humanlayer/ui/components/action-buttons/bypass-button.ui'
import { PermissionModeButton } from '@humanlayer/ui/components/action-buttons/permission-mode-button.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { MODEL_OPTIONS } from '@humanlayer/ui/constants/models'
import type { PermissionsMode, PermissionsModeNoBypass } from '@humanlayer/ui/constants/permission-modes'
import type { ProviderOption } from '@humanlayer/ui/constants/providers'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Data, Effect, Stream } from 'effect'
import { toast } from 'sonner'
import { uuidv7 } from 'uuidv7'

import { ContextWarningBanner } from '@/components/ContextWarningBanner.ui'
import { HostOfflineBadge } from '@/components/HostOfflineBadge.ui'
import { SessionCostBadge } from '@/components/SessionCostBadge.ui'
import { SETTINGS_SECTION_PATHS } from '@/components/settings/settings-sections'
import { TokenUsageBadge } from '@/components/TokenUsageBadge.ui'
import { navigate } from '@/effect-ui/router.ui'
import type { SessionHostSnapshot } from '@/hooks/live-queries/use-session-host-state.ui'
import { useCodingAgentSetupStore } from '@/hooks/stores/codingAgentSetupStore'
import { useDraftsStore } from '@/hooks/stores/draftsStore'
import { type ModelType, useSettingsStore } from '@/hooks/stores/settingsStore'
import { type SessionActionsUser, sessionActions } from '@/hooks/useSessionActions.ui'
import type { taskSettingsActionsOf, taskSettingsOf } from '@/hooks/useTaskSettings.ui'
import {
	AUTO_ADVANCE_FIELD_TO_SETTINGS_KEY,
	AUTO_ADVANCE_TRANSITIONS,
	findAutoAdvanceSourceLabel,
} from '@/lib/auto-advance-policy'
import {
	CLAUDE_SIGN_IN_VARIANT,
	type CodingAgentSetupHost,
	type CodingAgentSetupTarget,
	getCodingAgentSetupTarget,
} from '@/lib/coding-agent-setup'
import { getContextWarningThreshold, isContextWarningShown } from '@/lib/context-warning'
import { BUNDLED_MODEL_REGISTRY, type ModelRegistry } from '@/lib/model-registry'
import { deriveSessionHostView } from '@/lib/session-host-state'
import { sessionStatusLabel } from '@/lib/session-status-label'
import type { MobileInputAttachment, MobileInputSubmitMode } from '@/mobile/components/pure/MobileInput.ui'
import type { MobileModelOption } from '@/mobile/components/pure/MobileModelSelector.ui'
import { getSessionErrorDisplayMessage, resolveSessionErrorReason } from '@/utils/session-error-messages'
import { getTextFromContent } from '@/utils/tiptap-content'

// `useMobileSessionControls(...)` as streams, one pure derivation, Command bodies and two view functions. The page's
// Model holds what the hook's state and the hooks it called held:
//   - `session`, `currentTask`, `canSendPrompt`, `sessionId`, `onToggleArchive` as props of the page;
//   - `inputValue`: `Subscription.make('mobile-draft', [sessionId], ([sessionId]) => mobileDraftStream(sessionId).pipe(Stream.map(toMessage)))`,
//     read with `mobileInputValueOf(draft)`; `setMobileDraft(sessionId, value)` writes it;
//   - `settings`: `Subscription.make('mobile-controls-settings', mobileControlsSettingsStream().pipe(Stream.map(toMessage)))`;
//   - `models`: `hostModelRegistryStream(host_id)`, `host`: `sessionHostStateStream(...)`, `setupHost`: `codingAgentSetupHostStream(host_id)`,
//     `taskSettings`: `taskSettingsOf(...).settings`, the comments: `mobileTaskCommentsOf(...)`, the upload count: `useFileUpload.ui`;
//   - plain fields: `isModelSelectorOpen`, `isEffortSelectorOpen`, `isSubmittingContinue`, `attachments`, `fastModePendingEnable`.
// `mobileSessionControlsOf(...)` gives every derived value of the hook's return, `mobileContextCounter` and
// `mobileInputInfoRow` / `mobileInputActionButtons` the three ReactNode values (a fragment is an array the caller spreads
// into `.children(...)`; null when the hook returned null).

export type MobileSessionActionsUser = SessionActionsUser
type MobileSessionActions = ReturnType<typeof sessionActions>
type TaskSettings = ReturnType<typeof taskSettingsOf>['settings']
type UpdateAutoAdvance = ReturnType<typeof taskSettingsActionsOf>['updateAutoAdvance']

export type SessionLike = {
	id: string
	status?: string | null
	archived?: boolean | null
	labels?: unknown
	permissions_mode?: string | null
	model?: string | null
	coding_agent?: CodingAgent | null
	provider?: string | null
	task_id?: string | null
	host_id?: string | null
	organization_id?: string | null
	created_by?: string | null
	effort?: string | null
	fast_mode?: boolean | null
	error_message?: string | null
	error_reason?: SessionErrorReason | null
	context_window_tokens?: number | null
	context_window_limit?: number | null
	total_cost_usd?: number | null
	// jsonb column — may arrive as an object or a JSON string from Electric sync
	model_usage?: Record<string, unknown> | string | null
}

export type TaskLike = { id: string; workflow_type?: string | null; slug?: string | null }

const VALID_MODEL_VALUES = new Set(MODEL_OPTIONS.map((option) => option.value))

export function resolveMobileModelValue(
	modelTag: string | null | undefined,
	models: ModelRegistry = BUNDLED_MODEL_REGISTRY,
	codingAgent: CodingAgent | null | undefined = null,
	provider: ProviderOption | null | undefined = null,
): ModelType {
	if (!modelTag) return 'opus'
	const hostModel = models.hostModelFor({ agent: codingAgent, provider, model: modelTag })
	if (hostModel) return hostModel
	if (VALID_MODEL_VALUES.has(modelTag as (typeof MODEL_OPTIONS)[number]['value'])) return modelTag as ModelType
	if (modelTag.includes('sonnet-5-5') || modelTag.includes('sonnet_5_5')) return 'claude-sonnet-5-5'
	if (modelTag.includes('sonnet-5') || modelTag.includes('sonnet_5')) return 'claude-sonnet-5'
	if (modelTag.includes('sonnet') && (modelTag.includes('4-') || modelTag.includes('4_'))) {
		return 'claude-sonnet-4-6'
	}
	if (modelTag.includes('sonnet')) return 'claude-sonnet-5'
	if (modelTag.includes('haiku')) return 'claude-haiku-4-5-20251001'
	// Opus 5.5, Opus 5, and base 4.8/4.7 are 1M models, so any [1m]/-1m suffix folds to the base entry.
	if (modelTag.includes('opus-5-5') || modelTag.includes('opus_5_5')) return 'claude-opus-5-5'
	if (modelTag.includes('opus-5') || modelTag.includes('opus_5')) return 'claude-opus-5'
	if (modelTag.includes('4-8') || modelTag.includes('4_8')) return 'claude-opus-4-8'
	if (modelTag.includes('4-5') || modelTag.includes('4_5')) return 'claude-opus-4-5'
	if (modelTag.includes('4-7') || modelTag.includes('4_7')) return 'claude-opus-4-7'
	if (modelTag.includes('4-6') || modelTag.includes('4_6')) {
		// 4.6 keeps its 1M variant
		if (modelTag.includes('[1m]') || modelTag.includes('-1m')) return 'claude-opus-4-6-1m'
		return 'claude-opus-4-6'
	}
	// Generic opus fallback to shorthand (latest); stale opus-1m / opus[1m] folds here too
	if (modelTag.includes('opus')) return 'opus'
	return 'opus'
}

export function normalizePermissionsMode(mode: string | null | undefined): PermissionsMode {
	const parsed = permissionsModeSchema.safeParse(mode)
	return parsed.success ? parsed.data : 'default'
}

const EMPTY_EFFORT_LEVELS: readonly string[] = []

// `useDraftsStore((s) => s.drafts[sessionId] ?? null)`; read the text with `mobileInputValueOf`.
export const mobileDraftStream = (sessionId: string) =>
	zustandStream(useDraftsStore, (state) => state.drafts[sessionId] ?? null)

export type MobileDraftContent = Stream.Success<ReturnType<typeof mobileDraftStream>>

export const mobileInputValueOf = (draftContent: MobileDraftContent): string => getTextFromContent(draftContent)

// The hook's `setInputValue`.
export const setMobileDraft = (sessionId: string, value: string): Effect.Effect<void> =>
	Effect.sync(() => {
		if (value.length === 0) {
			useDraftsStore.getState().clearDraft(sessionId)
		} else {
			useDraftsStore.getState().setDraft(sessionId, value)
		}
	})

export interface MobileControlsSettings {
	readonly defaultModel: ModelType
	readonly showSessionCosts: boolean
	readonly contextWarningShown: boolean
}

// The four `useSettingsStore` selectors the hook read (`hideContextWarning` is `hideMobileContextWarning`).
export const mobileControlsSettingsStream = (): Stream.Stream<MobileControlsSettings> =>
	Stream.zipLatestAll(
		zustandStream(useSettingsStore, (state) => state.defaultModel),
		zustandStream(useSettingsStore, (state) => state.showSessionCosts),
		zustandStream(useSettingsStore, (state) => isContextWarningShown(state, Date.now())),
	).pipe(
		Stream.map(([defaultModel, showSessionCosts, contextWarningShown]) => ({
			defaultModel,
			showSessionCosts,
			contextWarningShown,
		})),
		Stream.changesWith(
			(left, right) =>
				left.defaultModel === right.defaultModel &&
				left.showSessionCosts === right.showSessionCosts &&
				left.contextWarningShown === right.contextWarningShown,
		),
	)

export const hideMobileContextWarning = (): Effect.Effect<void> =>
	Effect.sync(() => {
		useSettingsStore.getState().hideContextWarning()
	})

// What the composer's error line offers to do, by the order the hook checked: sign in to Claude, set up Codex, plain
// text for a start failure, open diagnostics, plain uppercase text.
export type MobileErrorAction = Data.TaggedEnum<{
	SignInToClaude: { readonly target: { variant: typeof CLAUDE_SIGN_IN_VARIANT; host: CodingAgentSetupHost } }
	SetUpCodex: { readonly target: CodingAgentSetupTarget; readonly label: string }
	StartFailure: {}
	ShowDiagnostics: {}
	PlainError: {}
}>
export const MobileErrorAction = Data.taggedEnum<MobileErrorAction>()

export interface MobileSessionControlsInput {
	readonly session: SessionLike | undefined
	readonly currentTask: TaskLike | undefined
	readonly taskSettings: TaskSettings
	readonly canSendPrompt: boolean
	readonly settings: MobileControlsSettings
	readonly models: ModelRegistry
	readonly host: SessionHostSnapshot
	readonly setupHost: CodingAgentSetupHost | null
	readonly inputValue: string
	readonly attachments: readonly MobileInputAttachment[]
	readonly pendingUploadCount: number
	readonly isSubmittingContinue: boolean
}

export interface MobileAutoAdvanceConfig {
	readonly show: boolean
	readonly field: keyof typeof AUTO_ADVANCE_FIELD_TO_SETTINGS_KEY | null
	readonly nextStepName: string | null
}

const autoAdvanceConfigOf = (
	session: SessionLike | undefined,
	currentTask: TaskLike | undefined,
): MobileAutoAdvanceConfig => {
	if (!session?.task_id) {
		return { show: false, field: null, nextStepName: null }
	}
	const sourceLabel = findAutoAdvanceSourceLabel(session.labels)
	if (!sourceLabel) {
		return { show: false, field: null, nextStepName: null }
	}
	const transition = AUTO_ADVANCE_TRANSITIONS[sourceLabel]
	if (sourceLabel === 'rpi:research' && currentTask?.workflow_type === 'prd_tdd') {
		return {
			show: transition.field !== null,
			field: transition.field,
			nextStepName: 'Product Requirements Document',
		}
	}
	return { show: transition.field !== null, field: transition.field, nextStepName: transition.nextStepName }
}

const errorActionOf = (input: {
	readonly session: SessionLike | undefined
	readonly setupHost: CodingAgentSetupHost | null
	readonly displayErrorMessage: string | null | undefined
	readonly isClaudeCodeSessionIdFailure: boolean
}): MobileErrorAction => {
	const { session, setupHost, displayErrorMessage, isClaudeCodeSessionIdFailure } = input
	// Codex missing-auth remediation label (reuses shared matcher; only for codelayer sessions).
	const codelayerAuthRemediationLabel =
		session?.coding_agent === 'codelayer' ? matchCodelayerAuthError(session?.error_message) : null
	const codelayerSetupTarget = getCodingAgentSetupTarget({
		agent: session?.coding_agent,
		provider: session?.provider,
		host: setupHost,
	})
	if (setupHost && session?.error_reason === 'auth_required') {
		return MobileErrorAction.SignInToClaude({ target: { variant: CLAUDE_SIGN_IN_VARIANT, host: setupHost } })
	}
	if (codelayerAuthRemediationLabel && codelayerSetupTarget) {
		return MobileErrorAction.SetUpCodex({ target: codelayerSetupTarget, label: codelayerAuthRemediationLabel })
	}
	if (isClaudeCodeSessionIdFailure) {
		return MobileErrorAction.StartFailure()
	}
	if (displayErrorMessage?.toLowerCase().includes('could not locate the claude code binary')) {
		return MobileErrorAction.ShowDiagnostics()
	}
	return MobileErrorAction.PlainError()
}

export interface MobileSessionControls {
	readonly modelOptions: MobileModelOption[]
	readonly selectedModel: ModelType
	/** The session's agent picks its model in its own terminal, so the app can't change it. */
	readonly isAgentSettingsLocked: boolean
	readonly statusLabel: string | null
	readonly isHostOffline: boolean
	readonly canAttach: boolean
	readonly taskSlug: string
	readonly autoAdvanceConfig: MobileAutoAdvanceConfig
	readonly isAutoAdvanceEnabled: boolean
	readonly effortSupported: boolean
	readonly effortLevels: readonly string[]
	readonly effortLabel: string
	readonly selectedEffort: string | null
	readonly isEffortDisabled: boolean
	readonly fastModeSupported: boolean
	readonly fastModeEnabled: boolean
	readonly isFastModeDisabled: boolean
	readonly showContextWarning: boolean
	readonly contextWindowTokens: number | null | undefined
	readonly displayErrorMessage: string | null | undefined
	readonly errorAction: MobileErrorAction
	readonly isClaudeCodeSessionIdFailure: boolean
	readonly hasCost: boolean
	readonly hasError: boolean
	readonly hasLostWarning: boolean
	/** False when the hook's `inputInfoRow` was null. */
	readonly hasInfoRow: boolean
	readonly isReadyForInput: boolean
	readonly isTransitionalStatus: boolean
	readonly isQueueStatus: boolean
	readonly isActiveSessionStatus: boolean
	readonly submitMode: MobileInputSubmitMode
	readonly isSubmitDisabled: boolean
	readonly isInterruptDisabled: boolean
	readonly isSendCommentsDisabled: boolean
	readonly isResponseEditorDisabled: boolean
}

// Everything `useMobileSessionControls` computed from its inputs, without its state, actions and ReactNodes.
export const mobileSessionControlsOf = (input: MobileSessionControlsInput): MobileSessionControls => {
	const {
		session,
		currentTask,
		taskSettings,
		canSendPrompt,
		settings,
		models,
		host,
		setupHost,
		inputValue,
		attachments,
		pendingUploadCount,
		isSubmittingContinue,
	} = input
	const { isHostOffline } = deriveSessionHostView(host.state, host.isLocal)
	const statusLabel = sessionStatusLabel(
		session?.status,
		host.state && host.hostLabel ? { state: host.state, hostLabel: host.hostLabel, isLocal: host.isLocal } : null,
	)
	const codingAgent = session?.coding_agent as CodingAgent | null | undefined
	// A session the daemon doesn't run (pi, opencode) picks its model in its own terminal.
	const isAgentSettingsLocked = codingAgent != null && !isLaunchableCodingAgent(codingAgent)
	const sessionProvider = session?.provider as ProviderOption | null | undefined

	const filteredOptions = models.optionsFor({ agent: codingAgent, provider: sessionProvider })
	const options = filteredOptions.length > 0 ? filteredOptions : MODEL_OPTIONS
	const modelOptions = options.map((option) => ({ value: option.value, label: option.label }))

	const selectedModel = resolveMobileModelValue(
		session?.model ?? settings.defaultModel,
		models,
		codingAgent,
		sessionProvider,
	)
	const capabilities = models.capabilitiesOf({ agent: codingAgent, provider: sessionProvider, model: selectedModel })

	const autoAdvanceConfig = autoAdvanceConfigOf(session, currentTask)
	const isAutoAdvanceEnabled = autoAdvanceConfig.field
		? !!taskSettings[AUTO_ADVANCE_FIELD_TO_SETTINGS_KEY[autoAdvanceConfig.field]]
		: false

	// Effort + Fast Mode capability gating (mirrors desktop ContinueSessionInput).
	const isEffortDisabled = isAgentSettingsLocked || session?.status === 'interrupt_requested'
	const selectedEffort = session?.effort ?? null
	const effortLevels = capabilities.effort.supported ? capabilities.effort.levels : EMPTY_EFFORT_LEVELS

	// Model-aware context-window warning threshold (200k for 1M/codex, else 100k).
	const contextWarningThreshold = getContextWarningThreshold(session?.provider, session?.model)
	const contextWindowTokens = session?.context_window_tokens
	const showContextWarning =
		settings.contextWarningShown && contextWindowTokens != null && contextWindowTokens >= contextWarningThreshold

	const isClaudeCodeSessionIdFailure =
		resolveSessionErrorReason(session?.error_reason, session?.error_message) === 'start_failed'
	const displayErrorMessage = getSessionErrorDisplayMessage(session?.error_reason, session?.error_message)
	const errorAction = errorActionOf({ session, setupHost, displayErrorMessage, isClaudeCodeSessionIdFailure })

	const hasError = session?.status === 'failed' && !!displayErrorMessage
	const hasLostWarning = session?.status === 'lost' && !!displayErrorMessage
	const hasCost = settings.showSessionCosts && session?.total_cost_usd != null
	const hasInfoRow =
		session !== undefined && (hasCost || isHostOffline || showContextWarning || hasError || hasLostWarning)

	const isReadyForInput =
		session?.status === 'ready_for_input' ||
		session?.status === 'needs_approval' ||
		session?.status === 'interrupted' ||
		session?.status === 'failed' ||
		session?.status === 'lost'

	// Transitional statuses where nothing may be dispatched (matches desktop's
	// isTransitional in ContinueSessionInput, which also covers waiting_for_agent).
	const isTransitionalStatus =
		session?.status === 'launching' ||
		session?.status === 'resuming' ||
		session?.status === 'interrupt_requested' ||
		session?.status === 'waiting_for_agent'

	// Statuses where the server enqueues send/queue intents instead of continuing.
	const isQueueStatus =
		session?.status === 'running' ||
		session?.status === 'needs_approval' ||
		session?.status === 'waiting_for_usage_limit'

	const hasContent = inputValue.trim().length > 0 || attachments.length > 0

	const isSubmitDisabled = (() => {
		if (!session) {
			return true
		}
		if (!canSendPrompt) {
			return true
		}
		if (isClaudeCodeSessionIdFailure) {
			return true
		}
		if (isSubmittingContinue) {
			return true
		}
		if (isHostOffline) {
			return true
		}
		if (pendingUploadCount > 0) {
			return true
		}
		if (isTransitionalStatus) {
			return true
		}
		if (!isQueueStatus && !isReadyForInput) {
			return true
		}
		return !hasContent
	})()

	const isSendCommentsDisabled = (() => {
		if (!session || !canSendPrompt) {
			return true
		}
		if (isClaudeCodeSessionIdFailure) {
			return true
		}
		if (isHostOffline) {
			return true
		}
		return isTransitionalStatus
	})()

	const taskSlug = currentTask?.slug ?? ''

	return {
		modelOptions,
		selectedModel,
		isAgentSettingsLocked,
		statusLabel,
		isHostOffline,
		canAttach: !!session?.task_id && !!taskSlug,
		taskSlug,
		autoAdvanceConfig,
		isAutoAdvanceEnabled,
		effortSupported: capabilities.effort.supported,
		effortLevels,
		effortLabel: (selectedEffort ?? 'effort').toUpperCase(),
		selectedEffort,
		isEffortDisabled,
		fastModeSupported: capabilities.fastMode.supported,
		fastModeEnabled: session?.fast_mode ?? false,
		isFastModeDisabled: isEffortDisabled,
		showContextWarning,
		contextWindowTokens,
		displayErrorMessage,
		errorAction,
		isClaudeCodeSessionIdFailure,
		hasCost,
		hasError,
		hasLostWarning,
		hasInfoRow,
		isReadyForInput,
		isTransitionalStatus,
		isQueueStatus,
		// Same "active" statuses SessionActionButtons uses to color the archive button as a warning.
		isActiveSessionStatus:
			session?.status === 'running' ||
			session?.status === 'needs_approval' ||
			session?.status === 'launching' ||
			session?.status === 'resuming',
		submitMode: isQueueStatus ? 'queue' : 'send',
		isSubmitDisabled,
		// The stop button only renders while isQueueStatus, so permission is the only extra gate. Interrupt stays
		// available when the host is offline.
		isInterruptDisabled: !session || !canSendPrompt || isClaudeCodeSessionIdFailure,
		isSendCommentsDisabled,
		isResponseEditorDisabled: isClaudeCodeSessionIdFailure || isHostOffline,
	}
}

// The hook's `mergeAttachments(base)`: the text and every attachment's mention id, space-joined.
export const mergeMobileAttachments = (base: string, attachments: readonly MobileInputAttachment[]): string =>
	[base, ...attachments.map((attachment) => attachment.id)]
		.map((part) => part.trim())
		.filter(Boolean)
		.join(' ')

// The hook's `handleUploaded`: a mention id already attached is not added again.
export const withMobileAttachment = (
	attachments: readonly MobileInputAttachment[],
	input: { readonly mentionId: string; readonly file: File },
): readonly MobileInputAttachment[] =>
	attachments.some((attachment) => attachment.id === input.mentionId)
		? attachments
		: [...attachments, { id: input.mentionId, label: input.file.name }]

// The hook's `handleRemoveAttachment`.
export const withoutMobileAttachment = (
	attachments: readonly MobileInputAttachment[],
	id: string,
): readonly MobileInputAttachment[] => attachments.filter((attachment) => attachment.id !== id)

export type MobileSendIntent = 'queue' | 'send'

export type MobileSendDecision = Data.TaggedEnum<{
	Ignored: {}
	Blocked: { readonly message: string }
	Dispatch: { readonly sessionId: string; readonly text: string; readonly intent: MobileSendIntent }
}>
export const MobileSendDecision = Data.taggedEnum<MobileSendDecision>()

// The hook's `handleSend`: nothing happens for an empty message, a queue while busy, a send while ready. After a
// `Dispatch`, clear the draft and the attachments in the same update (and set `isSubmittingContinue` for `'send'`, then
// reset it with the result of `dispatchMobileMessage`).
export const mobileSendDecisionOf = (input: {
	readonly session: SessionLike | undefined
	readonly sessionId: string
	readonly inputValue: string
	readonly attachments: readonly MobileInputAttachment[]
	readonly controls: Pick<MobileSessionControls, 'isQueueStatus' | 'isReadyForInput'>
}): MobileSendDecision => {
	const { session, sessionId, inputValue, attachments, controls } = input
	if (!session) {
		return MobileSendDecision.Ignored()
	}
	const text = mergeMobileAttachments(inputValue.trim(), attachments)
	if (!text) {
		return MobileSendDecision.Ignored()
	}
	// running / needs_approval: the server enqueues either way, so use the queue intent.
	if (controls.isQueueStatus) {
		return MobileSendDecision.Dispatch({ sessionId, text, intent: 'queue' })
	}
	if (!controls.isReadyForInput) {
		return MobileSendDecision.Ignored()
	}
	return MobileSendDecision.Dispatch({ sessionId: session.id, text, intent: 'send' })
}

// The hook's `sendMessageToSession(text)`: the guards, then the intent. `Dispatch` is `'queued'` for `'queue'` and
// `'sent'` for `'send'`; `Blocked` is `false` and its message is toasted with `notifyMobileSendBlocked`; `Ignored` is
// `false` with no toast.
export const mobileDirectSendDecisionOf = (input: {
	readonly session: SessionLike | undefined
	readonly sessionId: string
	readonly text: string
	readonly canSendPrompt: boolean
	readonly controls: Pick<
		MobileSessionControls,
		'isClaudeCodeSessionIdFailure' | 'isHostOffline' | 'isTransitionalStatus' | 'isQueueStatus' | 'statusLabel'
	>
}): MobileSendDecision => {
	const { session, sessionId, text, canSendPrompt, controls } = input
	if (!session || !text.trim()) {
		return MobileSendDecision.Ignored()
	}
	if (controls.isClaudeCodeSessionIdFailure) {
		return MobileSendDecision.Blocked({ message: 'Create a new session to continue' })
	}
	if (!canSendPrompt) {
		return MobileSendDecision.Blocked({ message: 'You do not have permission to send messages in this session' })
	}
	if (controls.isHostOffline) {
		return MobileSendDecision.Blocked({ message: 'Cannot send while the session host is offline' })
	}
	if (controls.isTransitionalStatus) {
		return MobileSendDecision.Blocked({
			message: `Cannot send while the session is ${controls.statusLabel?.toLowerCase() ?? 'busy'}`,
		})
	}
	// Queue while busy (running / needs_approval) so the optimistic write matches the server.
	return MobileSendDecision.Dispatch({ sessionId, text, intent: controls.isQueueStatus ? 'queue' : 'send' })
}

// The hook's `handleSendCommentsAndResolve` text: the drafted text, then the formatted comments, with the attachments.
export const mobileCommentsMessageOf = (input: {
	readonly formatted: string
	readonly inputValue: string
	readonly attachments: readonly MobileInputAttachment[]
}): string => {
	const editorText = input.inputValue.trim()
	return mergeMobileAttachments(
		editorText ? `${editorText}\n\n${input.formatted}` : input.formatted,
		input.attachments,
	)
}

export const notifyMobileSendBlocked = (message: string): Effect.Effect<void> =>
	Effect.sync(() => {
		toast.error(message)
	})

// Waits for a transaction to persist; a failure is toasted with `failure` (null: the action factory already toasts).
const persisted = (
	transaction: { readonly isPersisted: { readonly promise: Promise<unknown> } },
	failure: string | null,
): Effect.Effect<void> =>
	Effect.tryPromise(() => transaction.isPersisted.promise).pipe(
		Effect.asVoid,
		Effect.catch(() =>
			Effect.sync(() => {
				if (failure !== null) {
					toast.error(failure)
				}
			}),
		),
	)

// `continueV2` with a fresh message and event id. It resolves when the write persisted or failed; for `'send'` the
// result message resets `isSubmittingContinue`.
export const dispatchMobileMessage = (
	user: MobileSessionActionsUser,
	input: { readonly sessionId: string; readonly text: string; readonly intent: MobileSendIntent },
): Effect.Effect<void> =>
	Effect.suspend(() =>
		persisted(
			sessionActions(user).continueV2({
				sessionId: input.sessionId,
				messageId: uuidv7(),
				eventId: uuidv7(),
				text: input.text,
				intent: input.intent,
			}),
			null,
		),
	)

// `handleInterruptOnly`: interrupts without sending and keeps the draft.
export const interruptMobileSession = (
	user: MobileSessionActionsUser,
	input: { readonly session: SessionLike | undefined; readonly sessionId: string },
): Effect.Effect<void> =>
	Effect.suspend(() =>
		input.session
			? persisted(
					sessionActions(user).interruptSession({ sessionId: input.sessionId }),
					'Failed to interrupt session',
				)
			: Effect.void,
	)

const updatePermissionsMode = (
	user: MobileSessionActionsUser,
	session: SessionLike | undefined,
	mode: PermissionsMode,
): Effect.Effect<void> =>
	Effect.suspend(() =>
		session
			? persisted(
					sessionActions(user).updateSessionPermissions({ sessionId: session.id, permissionsMode: mode }),
					'Failed to update session permissions',
				)
			: Effect.void,
	)

// `handleToggleBypass`.
export const toggleMobileBypass = (
	user: MobileSessionActionsUser,
	session: SessionLike | undefined,
): Effect.Effect<void> =>
	updatePermissionsMode(
		user,
		session,
		normalizePermissionsMode(session?.permissions_mode) === 'bypass' ? 'default' : 'bypass',
	)

// `handlePermissionModeChange`.
export const changeMobilePermissionsMode = (
	user: MobileSessionActionsUser,
	session: SessionLike | undefined,
	mode: PermissionsModeNoBypass,
): Effect.Effect<void> => updatePermissionsMode(user, session, mode)

// `handleAutoAdvanceToggle`: `updateAutoAdvance` is the task settings action the page built for this task.
export const toggleMobileAutoAdvance = (input: {
	readonly currentTask: TaskLike | undefined
	readonly autoAdvanceConfig: MobileAutoAdvanceConfig
	readonly taskSettings: TaskSettings
	readonly updateAutoAdvance: UpdateAutoAdvance
}): Effect.Effect<void> =>
	Effect.suspend(() => {
		const { currentTask, autoAdvanceConfig, taskSettings, updateAutoAdvance } = input
		if (!currentTask || !autoAdvanceConfig.field) {
			return Effect.void
		}
		const settingsKey = AUTO_ADVANCE_FIELD_TO_SETTINGS_KEY[autoAdvanceConfig.field]
		const update: Parameters<UpdateAutoAdvance>[0] = {
			taskId: currentTask.id,
			[settingsKey]: !taskSettings[settingsKey],
		}
		return persisted(updateAutoAdvance(update), 'Failed to update auto-advance settings')
	})

// `handleModelChange`: also resets the effort and Fast Mode the new model no longer supports.
export const changeMobileModel = (
	user: MobileSessionActionsUser,
	input: {
		readonly session: SessionLike | undefined
		readonly nextModel: string
		readonly isAgentSettingsLocked: boolean
		readonly models: ModelRegistry
	},
): Effect.Effect<void> =>
	Effect.suspend(() => {
		const { session, nextModel, isAgentSettingsLocked, models } = input
		if (!session || isAgentSettingsLocked) {
			return Effect.void
		}
		const actions: MobileSessionActions = sessionActions(user)
		const codingAgent = session.coding_agent as CodingAgent | null | undefined
		const sessionProvider = session.provider as ProviderOption | null | undefined
		const modelWrite = persisted(
			actions.updateSessionModel({ sessionId: session.id, model: nextModel }),
			'Failed to update session model',
		)
		// Changing model can invalidate the current effort/fastMode — reset those in the same event when the
		// new model no longer supports them (mirrors desktop).
		const nextResolved = resolveMobileModelValue(nextModel, models, codingAgent, sessionProvider)
		const nextCapabilities = models.capabilitiesOf({
			agent: codingAgent,
			provider: sessionProvider,
			model: nextResolved,
		})
		const writes = [modelWrite]
		if (!nextCapabilities.effort.supported && session.effort != null) {
			writes.push(persisted(actions.updateSessionEffort({ sessionId: session.id, effort: null }), null))
		}
		if (!nextCapabilities.fastMode.supported && session.fast_mode) {
			writes.push(persisted(actions.updateSessionFastMode({ sessionId: session.id, fastMode: false }), null))
		}
		return Effect.all(writes, { concurrency: 'unbounded', discard: true })
	})

// `handleEffortChange`.
export const changeMobileEffort = (
	user: MobileSessionActionsUser,
	session: SessionLike | undefined,
	effort: string,
): Effect.Effect<void> =>
	Effect.suspend(() =>
		session
			? persisted(
					sessionActions(user).updateSessionEffort({ sessionId: session.id, effort }),
					'Failed to update reasoning effort',
				)
			: Effect.void,
	)

// `handleFastModeCommit`: the `commit` of `useFastModeToggleGuard.ui` (`decideFastModeToggle`, `confirmFastModeToggle`).
export const commitMobileFastMode = (
	user: MobileSessionActionsUser,
	session: SessionLike | undefined,
	next: boolean,
): Effect.Effect<void> =>
	Effect.suspend(() =>
		session
			? persisted(
					sessionActions(user).updateSessionFastMode({ sessionId: session.id, fastMode: next }),
					'Failed to update Fast Mode',
				)
			: Effect.void,
	)

// The info row's sign-in and set-up buttons: `errorAction.target` of `mobileSessionControlsOf`.
export const openMobileCodingAgentSetup = (target: CodingAgentSetupTarget): Effect.Effect<void> =>
	Effect.sync(() => {
		useCodingAgentSetupStore.getState().open({ target })
	})

// The info row's "Show Diagnostics" button: `navigateToSettings(navigate, 'diagnostics')`.
export const openMobileDiagnostics = (): Effect.Effect<void> => navigate({ to: SETTINGS_SECTION_PATHS.diagnostics })

// The hook's `contextCounter`: a condensed token badge on the composer pill row, null without a session or tokens.
export const mobileContextCounter = <Msg>(
	h: Html.H<Msg>,
	input: { readonly key?: string | undefined; readonly session: SessionLike | undefined },
) => {
	const { session } = input
	if (!session || session.context_window_tokens == null) {
		return null
	}
	return TokenUsageBadge(h, {
		key: input.key,
		props: {
			contextWindowTokens: session.context_window_tokens,
			contextWindowLimit: session.context_window_limit,
			provider: session.provider,
			model: session.model,
			condensed: true,
		},
	})
}

export interface MobileInfoRowMessages<Msg> {
	readonly ClickedSignInToClaude: NoInfer<Msg>
	readonly ClickedSetUpCodex: NoInfer<Msg>
	readonly ClickedShowDiagnostics: NoInfer<Msg>
	readonly ClickedDismissContextWarning: NoInfer<Msg>
}

const errorLinkClass = 'h-auto p-0 font-mono text-xs text-[var(--terminal-error)] hover:underline'

const errorLine = <Msg>(h: Html.H<Msg>, controls: MobileSessionControls, messages: MobileInfoRowMessages<Msg>) => {
	if (!controls.hasError) {
		return null
	}
	const { errorAction, displayErrorMessage } = controls
	return MobileErrorAction.$match(errorAction, {
		SignInToClaude: () =>
			Button(h, { variant: 'link', class: errorLinkClass })
				.on('click', messages.ClickedSignInToClaude)
				.children('Claude needs you to sign in. Sign in to Claude'),
		SetUpCodex: ({ label }) =>
			Button(h, { variant: 'link', class: errorLinkClass })
				.on('click', messages.ClickedSetUpCodex)
				.children(`Codex needs ${label} auth. Set up Codex`),
		StartFailure: () =>
			h.span
				.class('max-w-full break-words font-mono text-xs text-[var(--terminal-error)]')
				.children(displayErrorMessage),
		ShowDiagnostics: () =>
			Button(h, {
				variant: 'link',
				class: 'h-auto p-0 font-mono text-xs uppercase tracking-wider text-[var(--terminal-error)] hover:underline',
			})
				.on('click', messages.ClickedShowDiagnostics)
				.children(`${displayErrorMessage}: Show Diagnostics`),
		PlainError: () =>
			h.span
				.class('max-w-full break-words font-mono text-xs uppercase tracking-wider text-[var(--terminal-error)]')
				.children(displayErrorMessage),
	})
}

// The hook's `inputInfoRow`: the badges, the context warning and the error line, as an array to spread into the info row's
// children (null when the hook returned null). `Clicked...` messages carry no payload: the page's update resolves the
// target from `controls.errorAction` and runs `openMobileCodingAgentSetup`, or `openMobileDiagnostics`.
export const mobileInputInfoRow = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly session: SessionLike | undefined
		readonly controls: MobileSessionControls
		readonly messages: MobileInfoRowMessages<Msg>
	},
) => {
	const { session, controls, messages } = input
	if (!session || !controls.hasInfoRow) {
		return null
	}
	return [
		controls.hasCost
			? SessionCostBadge(h, {
					key: 'session-cost',
					props: {
						totalCostUsd: session.total_cost_usd,
						// SAFETY: the jsonb column arrives as an object or a JSON string; the badge parses both.
						modelUsage: session.model_usage as SessionModelUsage | string | null | undefined,
					},
				})
			: null,
		// Mobile has no in-composer daemon relaunch entry point (desktop-only), so the badge is informational here.
		controls.isHostOffline
			? HostOfflineBadge(h, {
					key: 'host-offline',
					hostName: session.host_id ? session.host_id.substring(0, 6) : null,
					action: [],
				})
			: null,
		controls.showContextWarning
			? ContextWarningBanner(h, {
					key: 'context-warning',
					onDismiss: () => messages.ClickedDismissContextWarning,
				})
			: null,
		controls.hasLostWarning
			? h.span
					.class(
						'max-w-full break-words font-mono text-xs uppercase tracking-wider text-[var(--terminal-warning)]',
					)
					.children(controls.displayErrorMessage)
			: null,
		errorLine(h, controls, messages),
	]
}

export interface MobileActionButtonsMessages<Msg> {
	readonly ToggledBypass: NoInfer<Msg>
	readonly PickedPermissionMode: (mode: PermissionsModeNoBypass) => NoInfer<Msg>
	readonly ToggledAutoAdvance: NoInfer<Msg>
	readonly ToggledArchive: NoInfer<Msg>
	readonly PickedFiles: (files: ReadonlyArray<File>) => NoInfer<Msg>
}

// The hook's `inputActionButtons`, as an array to spread into the action row (null without a session).
// `archiveShortcutKeys` is `shortcutKeycaps(keybindingDisplays.archive)`; `showArchive` is whether the page passed `onToggleArchive`.
export const mobileInputActionButtons = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly session: SessionLike | undefined
		readonly controls: MobileSessionControls
		readonly archiveShortcutKeys: readonly string[]
		readonly showArchive: boolean
		readonly messages: MobileActionButtonsMessages<Msg>
	},
) => {
	const { session, controls, archiveShortcutKeys, showArchive, messages } = input
	if (!session) {
		return null
	}
	const permissionsMode = normalizePermissionsMode(session.permissions_mode)
	return [
		BypassButton(h, {
			key: 'bypass',
			props: { enabled: permissionsMode === 'bypass' },
			onEmit: { Toggled: () => messages.ToggledBypass },
		}),
		PermissionModeButton(h, {
			key: 'permission-mode',
			props: {
				value: permissionsMode,
				disabled: session.coding_agent !== 'claude',
				disabledTooltip: 'Auto-Accept only available for claude code sessions',
			},
			onEmit: { Picked: ({ mode }) => messages.PickedPermissionMode(mode) },
		}),
		controls.autoAdvanceConfig.show
			? AutoAdvanceButton(h, {
					key: 'auto-advance',
					props: {
						enabled: controls.isAutoAdvanceEnabled,
						nextStepName: controls.autoAdvanceConfig.nextStepName ?? 'next step',
					},
					onEmit: { Toggled: () => messages.ToggledAutoAdvance },
				})
			: null,
		showArchive
			? ArchiveButton(h, {
					key: 'archive',
					props: {
						isArchived: session.archived ?? false,
						isActiveSession: controls.isActiveSessionStatus,
						shortcutKeys: archiveShortcutKeys,
					},
					onEmit: { Toggled: () => messages.ToggledArchive },
				})
			: null,
		controls.canAttach && !controls.isHostOffline
			? AttachFileButton(h, {
					key: 'attach-file',
					props: {},
					onEmit: { Picked: ({ files }) => messages.PickedFiles(files) },
				})
			: null,
	]
}
