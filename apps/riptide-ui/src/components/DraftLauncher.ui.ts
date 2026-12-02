import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { getPrimaryTargetDirectory } from '@humanlayer/db/utils/repository-directory'
import {
	type CodingAgent,
	type LaunchableCodingAgent,
	LAUNCHABLE_CODING_AGENT_VALUES,
} from '@humanlayer/schemas/coding-agent'
import { SelectableModelProviderZodSchema } from '@humanlayer/schemas/model-provider'
import { Button } from '@humanlayer/ui/components/button.ui'
import { BypassPermissionsDialog } from '@humanlayer/ui/components/bypass-permissions-dialog.ui'
import { DraftLauncherForm } from '@humanlayer/ui/components/draft-launcher-form.ui'
import { Field, FieldDescription, FieldLabel } from '@humanlayer/ui/components/field.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import type { SlashCommand } from '@humanlayer/ui/components/rich-text-editor.ui'
import { SaveDraftDialog } from '@humanlayer/ui/components/save-draft-dialog.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import type { StatusBarAgentOption } from '@humanlayer/ui/components/status-bar.ui'
import { HUMANLAYER_SLASH_COMMANDS } from '@humanlayer/ui/constants/humanlayer-skills'
import { findModelOption, getModelOptionsForAgentProvider } from '@humanlayer/ui/constants/models'
import type { PermissionsMode, PermissionsModeNoBypass } from '@humanlayer/ui/constants/permission-modes'
import { RPI_SKILLS, RPI_SLASH_COMMANDS } from '@humanlayer/ui/constants/rpi-skills'
import { SYSTEM_SLASH_COMMANDS } from '@humanlayer/ui/constants/system-slash-commands'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { ORPCError } from '@orpc/client'
import { and, eq } from '@tanstack/db'
import type { Content, Editor, JSONContent } from '@tiptap/core'
import { Data, Effect, Queue, Schema, Stream } from 'effect'
import { CircleAlert, CircleCheck, FolderKanban, Monitor } from 'lucide'
import { toast } from 'sonner'
import { uuidv7 } from 'uuidv7'
import z from 'zod/v4'

import { createSessionActions } from '@/actions/sessions'
import { LaunchDaemonEntryPoint } from '@/components/launch-daemon/LaunchDaemonEntryPoint.ui'
import { LaunchDaemonModal } from '@/components/launch-daemon/LaunchDaemonModal.ui'
import { createNavigationDecisionLatch } from '@/components/launcher-v3/drafts/LauncherRecentDraftsWired.ui'
import { AuthBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { readApi } from '@/effect-ui/query.ui'
import { navigate, readRouter } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { formFieldSubmitHotkeyStream } from '@/hooks/hotkeys/useFormFieldSubmitHotkey.ui'
import {
	agentCommandDiscoveryEnabledStream,
	agentSlashCommandRowsStream,
	discoverWorkspaceAgentCommandsStream,
	resolveAgentSlashCommands,
	settleWorkspacePath,
} from '@/hooks/live-queries/use-agent-slash-commands.ui'
import { isHostOnlineStream } from '@/hooks/live-queries/use-is-host-online.ui'
import { hostModelRegistryStream } from '@/hooks/live-queries/use-model-registry.ui'
import { recentDirectoriesOf, recentDirectoriesStream } from '@/hooks/live-queries/useRecentDirectories.ui'
import { taskArtifactsStream } from '@/hooks/live-queries/useTaskArtifacts.ui'
import { taskLastUsedHostStream } from '@/hooks/live-queries/useTaskLastUsedHost.ui'
import { type ModelType, type ProviderType, useSettingsStore } from '@/hooks/stores/settingsStore'
import { guardCodingAgentSetup } from '@/hooks/use-coding-agent-setup-guard.ui'
import { codingAgentSetupHostStream } from '@/hooks/use-coding-agent-setup-host.ui'
import { isColocatedHost, localHostIdStateStream, readLocalHostIdState } from '@/hooks/use-colocated.ui'
import { homeDirectoryStream } from '@/hooks/use-home-directory.ui'
import { hostAliasesStream } from '@/hooks/use-host-aliases.ui'
import {
	applyLaunchEvent,
	beginLaunch,
	canLaunchDaemon,
	createInitialLaunchDaemonState,
	expireHostWait,
	hostOnlineIdentity,
	hostWaitExpiryStream,
	isLaunchDaemonRunning,
	launchDaemon,
	type LaunchDaemonEvent,
	type LaunchDaemonState,
	launchDaemonView,
	type UseLaunchDaemonOptions,
	verifiedClaudePathStream,
} from '@/hooks/use-launch-daemon.ui'
import { type EditableTask, editableTasksStream } from '@/hooks/useEditableTasks.ui'
import {
	confirmFastModeToggle,
	decideFastModeToggle,
	fastModeWarningAcknowledgedStream,
} from '@/hooks/useFastModeToggleGuard.ui'
import { type FileMentionSuggestionProps } from '@/hooks/useFileMentionSuggestion.ui'
import {
	commandAndClose,
	continueQuery,
	fileMentionPositionOf,
	fileMentionSuggestion,
	initialFileMentionPosition,
} from '@/hooks/useFileMentionSuggestion.ui'
import { type UseFileUploadOptions } from '@/hooks/useFileUpload.ui'
import { planFileUploads, uploadDecision, uploadFile, UploadOutcome } from '@/hooks/useFileUpload.ui'
import { projectWorkspaceLaunchStream } from '@/hooks/useProjectWorkspaceLaunch.ui'
import {
	guardProjectSessionLaunch,
	LaunchGuardOutcome,
	type PendingRepositorySourceLaunch,
	repositorySourceSetupDialog,
} from '@/hooks/useRepositorySourceLaunchGuard.ui'
import { taskSettingsActionsOf } from '@/hooks/useTaskSettings.ui'
import { userInfoStream } from '@/hooks/useUserInfo.ui'
import { ViewportFileDrop } from '@/hooks/useViewportFileDrop.ui'
import { formatShortcut, resolveKeybindingDisplay } from '@/hotkeysCatalog'
import { validateDirectoryExists } from '@/integrations/desktop/filesystem'
import { captureException } from '@/integrations/sentry/sentry'
import { getCodelayerProviderForLaunch } from '@/lib/auto-advance'
import type { CodingAgentSetupHost } from '@/lib/coding-agent-setup'
import { isAttachedSessionsOnly } from '@/lib/daemon-version'
import { resolveEffectiveDraftWorkingDirectory } from '@/lib/draft-working-directory'
import { logger } from '@/lib/logger'
import { resolvePermissionsModeForSelectedModel } from '@/lib/model-permissions'
import { BUNDLED_MODEL_REGISTRY, type ModelRegistry } from '@/lib/model-registry'
import {
	DRAFT_LAUNCHER_PERMISSIONS_MODE_KEY,
	getLastSessionWorkingDir,
	setLastSessionWorkingDir,
} from '@/lib/preferences'
import type { ProjectWorkspaceLaunchState } from '@/lib/project-workspace-launch'
import { resolveNewCodexBackend } from '@/lib/resolve-new-codex-backend'
import { isDesktop } from '@/lib/utils'
import {
	deriveWorkspaceLaunchChoices,
	requiresRepositoryDirectoryForLaunch,
	resolveHostScopedTaskDirectory,
} from '@/lib/workspace-launch'

import { DirectorySearchInputWithFilesystem } from './DirectorySearchInputWithFilesystem.ui'
import { FastModeWarningDialog } from './FastModeWarningDialog.ui'
import { type FileMentionKeyHandle, FileMentionDropdown } from './FileMentionDropdown.ui'
import { RepositoryDirectoryDialog } from './RepositoryDirectoryDialog.ui'
import { TaskRepositorySourceSetupDialogWired } from './RepositorySourceSetupDialog.ui'
import { TaskSelector } from './TaskSelector.ui'
import { WorkspaceDirectorySelector } from './WorkspaceDirectorySelector.ui'

// Type for existing draft data from the database
export type ExistingDraft = {
	id: string
	task_id: string | null
	title: string | null
	prompt: string | null
	working_directory: string | null
	host_id: string | null
	model: string | null
	provider: string | null
	permissions_mode: string | null
	coding_agent: CodingAgent | null
}

type LaunchAgentType = LaunchableCodingAgent

// Form schema with zod validation
export const LAUNCHER_FALLBACK_SLASH_COMMANDS: SlashCommand[] = [
	...SYSTEM_SLASH_COMMANDS,
	...HUMANLAYER_SLASH_COMMANDS,
	...RPI_SLASH_COMMANDS,
]

export const LaunchFormSchema = z.object({
	title: z.string(),
	workingDirectory: z.string().min(1, 'Working directory is required'),
	hostId: z.string(),
	text: z.string().min(1, 'Prompt is required'),
	model: z.string(),
	codingAgent: z.enum(LAUNCHABLE_CODING_AGENT_VALUES),
	provider: SelectableModelProviderZodSchema,
	effort: z.string().optional(),
	fastMode: z.boolean().optional(),
})

type LaunchFormInput = z.infer<typeof LaunchFormSchema>

// Extract plain text from TipTap content, preserving newlines between paragraphs and hardBreaks.
export function getTextFromContent(content: Content | null): string {
	if (!content) {
		return ''
	}
	if (typeof content === 'string') {
		return content
	}

	const extractText = (node: JSONContent): string => {
		if (node.type === 'text') {
			return node.text || ''
		}
		if (node.type === 'mention') {
			const mentionId = node.attrs?.id || node.attrs?.label || ''
			if (mentionId.startsWith('/rpi:') || mentionId.startsWith('/hl:')) {
				const skillName = mentionId.slice(1)
				return `use the ${skillName} skill\n\n`
			}
			return mentionId
		}
		if (node.type === 'file-mention') {
			return node.attrs?.id || ''
		}
		if (node.type === 'hardBreak') {
			return '\n'
		}
		if (node.content) {
			const hasParagraphs = node.content.some((child) => child.type === 'paragraph')
			const separator = hasParagraphs ? '\n' : ''
			return node.content.map(extractText).join(separator)
		}
		return ''
	}

	return extractText(content)
}

// Resolve the form's codingAgent value when reopening a saved draft.
// - If the stored value is a known form-schema agent, use it.
// - Otherwise (null / 'opencode' / unknown) fall back to the user's default so the Zod
//   resolver never sees a value outside the form schema enum.
export function resolveCodingAgent(stored: string | null | undefined, fallback: LaunchAgentType): LaunchAgentType {
	if (stored === 'claude') {
		return stored
	}
	if (stored === 'codelayer') {
		return stored
	}
	if (stored === 'fold') {
		return 'codelayer'
	}
	return fallback
}

export function getStoredDefaultEffort(
	agent: LaunchAgentType,
	provider: ProviderType,
	defaults: { claude: string | undefined; anthropic: string | undefined; codex: string | undefined },
): string | undefined {
	if (agent === 'claude') {
		return defaults.claude
	}
	if (provider === 'anthropic') {
		return defaults.anthropic
	}
	if (provider === 'codex') {
		return defaults.codex
	}
	return undefined
}

export function getDirectoryInputKind(
	requiresRepositoryLocations: boolean,
	hasWorkspaceLaunchChoices: boolean,
	useFilesystemDirectory: boolean,
): 'planned' | 'workspace' | 'filesystem' | 'remote' {
	if (requiresRepositoryLocations) {
		return 'planned'
	}
	if (hasWorkspaceLaunchChoices) {
		return 'workspace'
	}
	if (useFilesystemDirectory) {
		return 'filesystem'
	}
	return 'remote'
}

interface WorkspaceSetupCopy {
	readonly pendingDescription: string
	readonly readyDescription: string | undefined
	readonly locateLabel: string
}

export const PLANNED_DIRECTORY_DESCRIPTION =
	'This task directory is created before the session starts. The session runs from here, not from the existing repository.'

/** Banner copy for a task whose repositories are declared on the task itself (workspace_spec). */
export function legacyWorkspaceSetupCopy(
	repositoryCount: number,
	repositoryDirectory: string | undefined,
): WorkspaceSetupCopy {
	if (repositoryCount > 1) {
		return {
			pendingDescription:
				'Choose the directory that holds the existing repositories. The task directories are created from them.',
			readyDescription: repositoryDirectory && `Existing repositories under ${repositoryDirectory}`,
			locateLabel: 'Locate repositories',
		}
	}
	return {
		pendingDescription: 'Choose where the existing repository lives. The task directory is created from it.',
		readyDescription: repositoryDirectory && `Existing repository at ${repositoryDirectory}`,
		locateLabel: 'Locate repository',
	}
}

/** Banner copy for a project-backed task; ready once every repository has a source on the host. */
export function projectWorkspaceSetupCopy(sourcesChosen: boolean, sourceSummary: string | null): WorkspaceSetupCopy {
	return {
		pendingDescription:
			'Choose where each repository comes from on this host. Worktrees are created from them when the session starts.',
		readyDescription: sourcesChosen && sourceSummary ? sourceSummary : undefined,
		locateLabel: 'Set up repositories',
	}
}

const LAST_USED_HOST_KEY = 'riptide:lastUsedHostId'

// `useLocalStorage`'s reads and writes: JSON values, and a write announced as a `storage` event so every reader follows.
const readStoredJson = <A>(key: string, initial: A): A => {
	try {
		const raw = window.localStorage.getItem(key)
		// SAFETY: the key only ever holds what writeStoredJson wrote for this type.
		return raw === null ? initial : (JSON.parse(raw) as A)
	} catch {
		return initial
	}
}

const writeStoredJson = (key: string, value: unknown) => {
	try {
		const raw = JSON.stringify(value)
		window.localStorage.setItem(key, raw)
		window.dispatchEvent(new StorageEvent('storage', { key, newValue: raw }))
	} catch {
		// Storage is blocked; there is nothing to persist.
	}
}

const localStorageStream = <A>(key: string, initial: A): Stream.Stream<A> =>
	Stream.suspend(() => {
		if (window.localStorage.getItem(key) === null) {
			writeStoredJson(key, initial)
		}
		return storeStream({
			subscribe: (changed) => {
				window.addEventListener('storage', changed)
				return () => window.removeEventListener('storage', changed)
			},
			read: () => window.localStorage.getItem(key),
		}).pipe(Stream.map((raw) => (raw === null ? initial : readStoredJson(key, initial))))
	})

// The settings the launcher reads (`useSettingsStore((s) => s.field)`), as one value compared field by field.
type SettingsState = ReturnType<typeof useSettingsStore.getState>

const settingsOf = (state: SettingsState) => ({
	defaultAgent: state.defaultAgent,
	defaultClaudeCodeModel: state.defaultClaudeCodeModel,
	defaultCodelayerProvider: state.defaultCodelayerProvider,
	defaultCodelayerCodexModel: state.defaultCodelayerCodexModel,
	defaultCodelayerXaiModel: state.defaultCodelayerXaiModel,
	useFoldCodingAgent: state.useFoldCodingAgent,
	defaultClaudeCodeEffort: state.defaultClaudeCodeEffort,
	defaultCodelayerAnthropicEffort: state.defaultCodelayerAnthropicEffort,
	defaultCodelayerCodexEffort: state.defaultCodelayerCodexEffort,
	defaultClaudeCodeFastMode: state.defaultClaudeCodeFastMode,
	defaultCodelayerCodexFastMode: state.defaultCodelayerCodexFastMode,
	syncForceMode: state.syncForceMode,
	sendMessageKeybinding: state.sendMessageKeybinding,
	localDaemonEnabled: state.localDaemonEnabled,
	defaultDirectory: state.defaultDirectory,
})

type Settings = ReturnType<typeof settingsOf>

const sameSettings = (left: Settings, right: Settings) =>
	left.defaultAgent === right.defaultAgent &&
	left.defaultClaudeCodeModel === right.defaultClaudeCodeModel &&
	left.defaultCodelayerProvider === right.defaultCodelayerProvider &&
	left.defaultCodelayerCodexModel === right.defaultCodelayerCodexModel &&
	left.defaultCodelayerXaiModel === right.defaultCodelayerXaiModel &&
	left.useFoldCodingAgent === right.useFoldCodingAgent &&
	left.defaultClaudeCodeEffort === right.defaultClaudeCodeEffort &&
	left.defaultCodelayerAnthropicEffort === right.defaultCodelayerAnthropicEffort &&
	left.defaultCodelayerCodexEffort === right.defaultCodelayerCodexEffort &&
	left.defaultClaudeCodeFastMode === right.defaultClaudeCodeFastMode &&
	left.defaultCodelayerCodexFastMode === right.defaultCodelayerCodexFastMode &&
	left.syncForceMode === right.syncForceMode &&
	left.sendMessageKeybinding === right.sendMessageKeybinding &&
	left.localDaemonEnabled === right.localDaemonEnabled &&
	left.defaultDirectory === right.defaultDirectory

const settingsStream = (): Stream.Stream<Settings> =>
	zustandStream(useSettingsStore, settingsOf).pipe(Stream.changesWith(sameSettings))

// The defaults the React component computed with closures over its settings.
const getDefaultModel = (settings: Settings, agent: LaunchAgentType, provider: ProviderType): ModelType => {
	if (agent === 'claude') {
		return settings.defaultClaudeCodeModel
	}
	if (provider === 'xai') {
		return settings.defaultCodelayerXaiModel
	}
	return settings.defaultCodelayerCodexModel
}

const getAvailableModel = (
	settings: Settings,
	agent: LaunchAgentType,
	provider: ProviderType,
	storedModel: string | null | undefined,
): ModelType => {
	const modelOptions = getModelOptionsForAgentProvider({ agent, provider })
	// A stored model the bundled table has never heard of came from a host catalog; keep it. Only
	// a bundled id that belongs to another provider is replaced.
	const offeredHere = modelOptions.some((option) => option.value === storedModel)
	const hostOnly = storedModel !== undefined && storedModel !== null && findModelOption(storedModel) === undefined
	if (storedModel && (offeredHere || hostOnly)) {
		return storedModel
	}
	return getDefaultModel(settings, agent, provider)
}

const getConfiguredDefaultEffort = (
	settings: Settings,
	agent: LaunchAgentType,
	provider: ProviderType,
	model: string,
	registry: ModelRegistry = BUNDLED_MODEL_REGISTRY,
): string | undefined => {
	const capabilities = registry.capabilitiesOf({ agent, provider, model })
	const capability = capabilities.effort
	if (!capability.supported) {
		return undefined
	}

	const storedDefault = getStoredDefaultEffort(agent, provider, {
		claude: settings.defaultClaudeCodeEffort,
		anthropic: settings.defaultCodelayerAnthropicEffort,
		codex: settings.defaultCodelayerCodexEffort,
	})
	if (storedDefault && (capability.levels as string[]).includes(storedDefault)) {
		return storedDefault
	}
	return capabilities.defaultEffort
}

const getConfiguredDefaultFastMode = (
	settings: Settings,
	agent: LaunchAgentType,
	provider: ProviderType,
	model: string,
	registry: ModelRegistry = BUNDLED_MODEL_REGISTRY,
): boolean | undefined => {
	const capability = registry.capabilitiesOf({ agent, provider, model }).fastMode
	if (!capability.supported) {
		return undefined
	}
	if (agent === 'claude') {
		return settings.defaultClaudeCodeFastMode
	}
	if (provider === 'codex') {
		return settings.defaultCodelayerCodexFastMode
	}
	return undefined
}

const getDefaultCodingAgent = (settings: Settings): LaunchAgentType =>
	settings.defaultAgent === 'codelayer' ? 'codelayer' : 'claude'

const getDefaultProvider = (settings: Settings, agent: LaunchAgentType): ProviderType => {
	if (agent === 'claude') {
		return 'anthropic'
	}
	return getCodelayerProviderForLaunch(settings.defaultCodelayerProvider, settings.useFoldCodingAgent)
}

// The form after `applyConfiguredDefaults`: effort and fast mode follow the model's capabilities.
const withConfiguredDefaults = (
	settings: Settings,
	form: LaunchFormInput,
	agent: LaunchAgentType,
	provider: ProviderType,
	model: string,
	registry: ModelRegistry,
): LaunchFormInput => ({
	...form,
	effort: getConfiguredDefaultEffort(settings, agent, provider, model, registry),
	fastMode: getConfiguredDefaultFastMode(settings, agent, provider, model, registry),
})

// The form after `applyLaunchConfiguration`.
const withLaunchConfiguration = (
	settings: Settings,
	form: LaunchFormInput,
	agent: LaunchAgentType,
	provider: ProviderType,
	model: string,
	registry: ModelRegistry,
): LaunchFormInput => withConfiguredDefaults(settings, { ...form, provider, model }, agent, provider, model, registry)

// The editor content a draft or the route's prefill starts from.
const initialContentOf = (props: Props): Content | null => {
	const { existingDraft, initialSlashCommand, initialPrompt } = props
	if (existingDraft?.prompt) {
		return {
			type: 'doc',
			content: [{ type: 'paragraph', content: [{ type: 'text', text: existingDraft.prompt }] }],
		}
	}
	if (initialSlashCommand) {
		const nodes: Array<Record<string, unknown>> = [
			{ type: 'mention', attrs: { id: initialSlashCommand, label: initialSlashCommand } },
			{ type: 'text', text: ' ' },
		]
		if (initialPrompt) {
			// Strip redundant skill prefix — the mention badge already provides it via getTextFromContent
			const skillName = initialSlashCommand.slice(1) // '/rpi:create-plan' → 'rpi:create-plan'
			const prefix = `use the ${skillName} skill`
			const cleanedPrompt = initialPrompt.startsWith(prefix)
				? initialPrompt.slice(prefix.length).trimStart()
				: initialPrompt
			if (cleanedPrompt) {
				nodes.push({ type: 'text', text: cleanedPrompt })
			}
		}
		// SAFETY: tiptap accepts this document shape.
		return { type: 'doc', content: [{ type: 'paragraph', content: nodes }] } as Content
	}
	if (initialPrompt) {
		return {
			type: 'doc',
			content: [{ type: 'paragraph', content: [{ type: 'text', text: initialPrompt }] }],
		}
	}
	return null
}

// Derive a default title from slash command + task context (e.g. "research: Fix Auth Login Bug").
// Returns '' when there is no slash command or task name, so the launch path's AI title
// generation (`!title && text`) can still run.
const deriveDefaultTitle = (props: Props, taskName: string | undefined): string => {
	const { initialSlashCommand } = props
	if (!initialSlashCommand || !taskName) {
		return ''
	}
	const skillName = initialSlashCommand.startsWith('/') ? initialSlashCommand.slice(1) : initialSlashCommand
	const skill = RPI_SKILLS.find((candidate) => candidate.name === skillName)
	const phase = skill?.label.title ?? skillName.replace('rpi:create-', '').replace('rpi:', '')
	return `${phase}: ${taskName}`
}

// Initialize form with draft values directly. When the draft changes, the route's key changes and this mounts again.
const initialFormValues = (
	settings: Settings,
	props: Props,
	initialContent: Content | null,
	taskName: string | undefined,
): LaunchFormInput => {
	const { existingDraft, initialModel, initialTitle, initialWorkingDirectory } = props
	if (existingDraft) {
		const codingAgent = resolveCodingAgent(existingDraft.coding_agent, getDefaultCodingAgent(settings))
		const parsedProvider = SelectableModelProviderZodSchema.safeParse(existingDraft.provider)
		const provider =
			codingAgent === 'codelayer' && parsedProvider.success
				? getCodelayerProviderForLaunch(parsedProvider.data, settings.useFoldCodingAgent)
				: getDefaultProvider(settings, codingAgent)
		const model = getAvailableModel(settings, codingAgent, provider, existingDraft.model)
		return {
			title: existingDraft.title ?? '',
			workingDirectory: existingDraft.working_directory ?? '',
			hostId: existingDraft.host_id ?? '',
			text: existingDraft.prompt ?? '',
			model,
			codingAgent,
			provider,
			effort: getConfiguredDefaultEffort(settings, codingAgent, provider, model),
			fastMode: getConfiguredDefaultFastMode(settings, codingAgent, provider, model),
		}
	}
	const codingAgent = getDefaultCodingAgent(settings)
	const provider = getDefaultProvider(settings, codingAgent)
	const model = getAvailableModel(settings, codingAgent, provider, initialModel)
	return {
		title: initialTitle ?? deriveDefaultTitle(props, taskName),
		workingDirectory: initialWorkingDirectory ?? settings.defaultDirectory,
		hostId: '',
		text: getTextFromContent(initialContent),
		model,
		codingAgent,
		provider,
		effort: getConfiguredDefaultEffort(settings, codingAgent, provider, model),
		fastMode: getConfiguredDefaultFastMode(settings, codingAgent, provider, model),
	}
}

// ===== Live queries =====

const taskRowsStream = (taskId: string | null) =>
	syncLiveQueryStream((q, { tasksCollection }) => {
		if (!taskId) {
			return undefined
		}
		return q.from({ tasks: tasksCollection }).where(({ tasks }) => eq(tasks.id, taskId))
	})

type TaskRows = Stream.Success<ReturnType<typeof taskRowsStream>>

// All task_user_settings for the current user, keyed by task_id: ownership-aware auto-fill and checkbox auto-toggle.
const userSettingsStream = (userId: string | null) =>
	syncLiveQueryStream((q, { taskUserSettingsCollection }) => {
		if (!userId) {
			return undefined
		}
		return q.from({ s: taskUserSettingsCollection }).where(({ s }) => eq(s.user_id, userId))
	})

type UserSettingsRows = Stream.Success<ReturnType<typeof userSettingsStream>>

// Online hosts owned by the current user.
const onlineHostsStream = (userId: string | null) =>
	syncLiveQueryStream((q, { onlineHostsCollection }) => {
		if (!userId) {
			return undefined
		}
		return q
			.from({ hosts: onlineHostsCollection })
			.where(({ hosts }) => and(eq(hosts.user_id, userId), eq(hosts.status, 'online')))
			.select(({ hosts }) => ({
				host_id: hosts.host_id,
				organization_id: hosts.organization_id,
				user_id: hosts.user_id,
				host_name: hosts.host_name,
				capabilities: hosts.capabilities,
			}))
			.orderBy(({ hosts }) => hosts.host_name, 'asc')
	})

type OnlineHostRows = Stream.Success<ReturnType<typeof onlineHostsStream>>

const workspaceSetupStream = (taskId: string | null) =>
	syncLiveQueryStream((q, { taskWorkspaceSetupForHostCollection }) => {
		if (!taskId) {
			return undefined
		}
		return q.from({ setup: taskWorkspaceSetupForHostCollection }).where(({ setup }) => eq(setup.task_id, taskId))
	})

type WorkspaceSetupRows = Stream.Success<ReturnType<typeof workspaceSetupStream>>

type RecentDirectoryRows = Stream.Success<ReturnType<typeof recentDirectoriesStream>>
type AgentSlashCommandRows = Stream.Success<ReturnType<typeof agentSlashCommandRowsStream>>

interface TaskLastUsedHost {
	readonly hostId: string | null
	readonly isReady: boolean
}

type HostAliases = Stream.Success<ReturnType<typeof hostAliasesStream>>

type FileMentionSuggestionValue = ReturnType<typeof fileMentionSuggestion>
type FileMentionPosition = typeof initialFileMentionPosition

interface RepositoryDirectorySelection {
	readonly taskId: string
	readonly hostId: string
	readonly directory: string
}

const EditorCommandSchema = Schema.Struct({
	id: Schema.Number,
	action: Schema.Literals(['focus', 'focusEnd', 'blur', 'blurImmediately']),
})

type EditorCommand = typeof EditorCommandSchema.Type

// What a launch needs from the form and the surrounding state when it starts.
interface LaunchRequest {
	readonly data: LaunchFormInput
	readonly hostId: string
	readonly codingAgent: LaunchFormInput['codingAgent']
	readonly provider: ProviderType
	readonly selectedEffort: string | undefined
	readonly fastMode: boolean | undefined
	readonly permissionsMode: PermissionsMode
	readonly draftId: string | undefined
	readonly selectedTaskId: string | null
	readonly workspaceId: string | null
	readonly repositoryDirectory: string | undefined
	readonly launchWorkingDirectory: string
	readonly isColocated: boolean
	readonly isWorkspaceNowTask: boolean
	readonly isProjectBackedTask: boolean
	readonly updateTaskDir: boolean
	readonly mayUpdateTaskDefaultDirectory: boolean
	readonly selectedTask: Parameters<typeof taskSettingsActionsOf>[0]['task']
	readonly selectedTaskUserSettings: Parameters<typeof taskSettingsActionsOf>[0]['userSettings']
	readonly diffCommentDeliveryMode: 'send' | 'send-and-resolve' | undefined
	readonly diffCommentRootIds: ReadonlyArray<string> | undefined
	readonly userId: string | null
	readonly dbOrganizationId: string | null
	readonly launchingRef: { current: boolean }
	// A launch that waited for repository sources keeps the ids it started with.
	readonly ids: { readonly sessionId: string; readonly eventId: string } | null
}

interface DraftSaveRequest {
	readonly values: LaunchFormInput
	readonly draftId: string | undefined
	readonly selectedTaskId: string | null
	readonly hostId: string
	readonly useFoldCodingAgent: boolean
	readonly selectedEffort: string | undefined
	readonly fastMode: boolean | undefined
	readonly permissionsMode: PermissionsMode
}

// What to do once a coding-agent setup guard lets the user continue.
type AfterSetupGuard = Data.TaggedEnum<{
	ChangeAgent: { readonly agent: LaunchFormInput['codingAgent']; readonly provider: ProviderType }
	ChangeHost: { readonly hostId: string }
}>
const AfterSetupGuard = Data.taggedEnum<AfterSetupGuard>()

type PendingSourceLaunch = PendingRepositorySourceLaunch<unknown>

// ===== Schemas =====

export const DraftLauncherProps = Schema.Struct({
	existingDraft: opaque<ExistingDraft | null>(),
	draftId: Schema.optional(Schema.String),
	taskId: Schema.optional(Schema.String),
	// New optional pre-population fields
	initialPrompt: Schema.optional(Schema.String),
	/** Slash command to pre-fill as a mention badge (e.g. '/rpi:create-plan') */
	initialSlashCommand: Schema.optional(Schema.String),
	initialTitle: Schema.optional(Schema.String),
	initialWorkingDirectory: Schema.optional(Schema.String),
	initialPermissionsMode: Schema.optional(opaque<PermissionsMode>()),
	initialModel: Schema.optional(Schema.String),
	initialUpdateTaskDir: Schema.optional(Schema.Boolean),
	diffCommentDeliveryMode: Schema.optional(Schema.Literals(['send', 'send-and-resolve'])),
	diffCommentRootIds: Schema.optional(Schema.Array(Schema.String)),
})

type Props = typeof DraftLauncherProps.Type

const DraftLauncherModel = Schema.Struct({
	// The form's values (react-hook-form's `watch`) and the defaults `form.reset()` goes back to.
	form: opaque<LaunchFormInput>(),
	defaultForm: opaque<LaunchFormInput>(),
	content: opaque<Content | null>(),
	selectedTaskId: Schema.NullOr(Schema.String),
	updateTaskDir: Schema.Boolean,
	isWorkingDirValid: Schema.Boolean,
	permissionsMode: opaque<PermissionsMode>(),
	bypassDialogOpen: Schema.Boolean,
	modelSelectorOpen: Schema.Boolean,
	effortSelectorOpen: Schema.Boolean,
	fastModePendingEnable: Schema.Boolean,
	isLaunching: Schema.Boolean,
	// Readable synchronously by the navigation blocker, which the render snapshot is not (see the React `isLaunchingRef`).
	launchingRef: opaque<{ current: boolean }>(),
	repositoryDirectoryDialogOpen: Schema.Boolean,
	repositoryDirectorySelection: Schema.NullOr(opaque<RepositoryDirectorySelection>()),
	repositorySourceDialogOpen: Schema.Boolean,
	// A project launch waiting for repository sources, and the request to run again once they are saved.
	pendingSourceLaunch: Schema.NullOr(opaque<PendingSourceLaunch>()),
	pendingSourceRequest: Schema.NullOr(opaque<LaunchRequest>()),
	saveDraftDialogOpen: Schema.Boolean,
	// Resolves the blocked navigation: `true` keeps blocking, `false` lets it proceed.
	saveDraftDecision: Schema.NullOr(opaque<{ readonly decide: (blocked: boolean) => void }>()),
	launchModalOpen: Schema.Boolean,
	launchDaemon: opaque<LaunchDaemonState>(),
	isTargetHostOnline: Schema.Boolean,
	verifiedClaudePath: Schema.NullOr(Schema.String),
	editor: Schema.NullOr(opaque<Editor>()),
	editorCommand: Schema.optional(EditorCommandSchema),
	fileMentionSuggestion: opaque<FileMentionSuggestionValue>(),
	fileMentionOpen: Schema.Boolean,
	fileMentionPosition: opaque<FileMentionPosition>(),
	fileMentionQuery: Schema.String,
	fileMentionProps: Schema.NullOr(opaque<FileMentionSuggestionProps>()),
	fileMentionKeyHandle: opaque<FileMentionKeyHandle>(),
	pendingUploadCount: Schema.Number,
	// File names reserved while an upload of the task is in flight, per task id.
	reservedFileNames: opaque<ReadonlyMap<string, ReadonlyArray<string>>>(),
	taskArtifacts: opaque<ReadonlyArray<{ readonly file_name: string }>>(),
	// Read from the app's providers and stores.
	userId: Schema.NullOr(Schema.String),
	organizationId: Schema.NullOr(Schema.String),
	dbOrganizationId: Schema.NullOr(Schema.String),
	settings: opaque<Settings>(),
	fastModeAcknowledged: Schema.Boolean,
	lastUsedHostId: Schema.NullOr(Schema.String),
	storedPermissionsMode: opaque<PermissionsMode>(),
	homeDirectory: Schema.NullOr(Schema.String),
	localHostId: Schema.NullOr(Schema.String),
	aliases: Schema.NullOr(opaque<NonNullable<HostAliases['data']>>()),
	sortedTasks: opaque<ReadonlyArray<EditableTask>>(),
	specificTask: Schema.NullOr(opaque<TaskRows>()),
	selectedTask: Schema.NullOr(opaque<TaskRows>()),
	userSettings: Schema.NullOr(opaque<UserSettingsRows>()),
	onlineHosts: Schema.NullOr(opaque<OnlineHostRows>()),
	taskLastUsedHost: opaque<TaskLastUsedHost>(),
	workspaceSetup: Schema.NullOr(opaque<WorkspaceSetupRows>()),
	projectWorkspace: Schema.NullOr(opaque<ProjectWorkspaceLaunchState>()),
	recentDirectories: Schema.NullOr(opaque<RecentDirectoryRows>()),
	models: opaque<ModelRegistry>(),
	setupHost: Schema.NullOr(opaque<CodingAgentSetupHost>()),
	discoveryEnabled: Schema.Boolean,
	slashCommandRows: Schema.NullOr(opaque<AgentSlashCommandRows>()),
	settledWorkspacePath: Schema.String,
})

type Model = typeof DraftLauncherModel.Type

const Files = Schema.Array(Schema.instanceOf(File))
const Mode = Schema.Literals(['default', 'accept_edits', 'auto'])

export const DraftLauncherMessage = UiSchema.TaggedEnum({
	// What the app's providers and stores report.
	ChangedAuth: { userId: Schema.NullOr(Schema.String), organizationId: Schema.NullOr(Schema.String) },
	ChangedUserInfo: { dbOrganizationId: Schema.NullOr(Schema.String) },
	ChangedSettings: { settings: opaque<Settings>() },
	ChangedFastModeAcknowledgement: { acknowledged: Schema.Boolean },
	ChangedLastUsedHostId: { hostId: Schema.NullOr(Schema.String) },
	ChangedStoredPermissionsMode: { mode: opaque<PermissionsMode>() },
	ChangedHomeDirectory: { directory: Schema.String },
	ChangedLocalHostId: { localHostId: Schema.NullOr(Schema.String) },
	ChangedHostAliases: { aliases: Schema.NullOr(opaque<NonNullable<HostAliases['data']>>()) },
	// What the sync collections report.
	ChangedEditableTasks: { tasks: opaque<ReadonlyArray<EditableTask>>() },
	ChangedSpecificTask: { read: opaque<TaskRows>() },
	ChangedSelectedTask: { read: opaque<TaskRows>() },
	ChangedUserSettings: { read: opaque<UserSettingsRows>() },
	ChangedOnlineHosts: { read: opaque<OnlineHostRows>() },
	ChangedTaskLastUsedHost: { lastUsed: opaque<TaskLastUsedHost>() },
	ChangedWorkspaceSetup: { read: opaque<WorkspaceSetupRows>() },
	ChangedProjectWorkspace: { state: Schema.NullOr(opaque<ProjectWorkspaceLaunchState>()) },
	ChangedRecentDirectories: { read: opaque<RecentDirectoryRows>() },
	ChangedModelRegistry: { models: opaque<ModelRegistry>() },
	ChangedSetupHost: { host: Schema.NullOr(opaque<CodingAgentSetupHost>()) },
	ChangedDiscoveryEnabled: { enabled: Schema.Boolean },
	ChangedSlashCommandRows: { read: opaque<AgentSlashCommandRows>() },
	SettledWorkspacePath: { path: Schema.String },
	ChangedTaskArtifacts: { artifacts: opaque<ReadonlyArray<{ readonly file_name: string }>>() },
	// The draft form.
	UpdatedTitle: { title: Schema.String },
	UpdatedWorkingDirectory: { value: Schema.String },
	BlurredWorkingDirectory: { path: Schema.String },
	ChangedContent: { content: opaque<Content>() },
	PickedFormModel: { model: Schema.String },
	PickedAgentOption: { option: opaque<StatusBarAgentOption>() },
	RequestedOpenModelSelector: {},
	RequestedCloseModelSelector: {},
	PickedEffort: { effort: Schema.String },
	RequestedOpenEffortSelector: {},
	RequestedCloseEffortSelector: {},
	ToggledFastMode: { next: Schema.Boolean },
	ToggledBypass: {},
	PickedPermissionMode: { mode: Mode },
	RequestedSubmit: {},
	PressedSubmitHotkey: {},
	RequestedDiscard: {},
	ToggledUpdateTaskDir: { checked: Schema.Boolean },
	CreatedEditor: { editor: opaque<Editor>() },
	PickedHost: { hostId: Schema.String },
	ChangedTask: { taskId: Schema.NullOr(Schema.String) },
	// Files.
	UploadedFiles: { files: Files },
	DroppedViewportFiles: { files: Files },
	CompletedUploadFile: { outcome: opaque<UploadOutcome>() },
	// The file mention dropdown.
	CreatedFileMentionSuggestion: { suggestion: opaque<FileMentionSuggestionValue>() },
	StartedFileMention: { props: opaque<FileMentionSuggestionProps>() },
	UpdatedFileMention: { props: opaque<FileMentionSuggestionProps>() },
	ExitedFileMention: {},
	EscapedFileMention: {},
	PickedFileMentionItem: {
		item: opaque<{ id: string; label: string; isDirectory: boolean; isArtifact: boolean }>(),
	},
	RequestedContinueFileMentionQuery: { text: Schema.String },
	// Hotkeys.
	PressedEscape: {},
	PressedToggleBypass: {},
	PressedToggleAutoAccept: {},
	PressedToggleModelSelector: {},
	PressedFocusEditor: {},
	// The launch.
	StartedLaunch: {},
	FailedLaunch: {},
	ResetForm: {},
	NeedsRepositorySources: {
		pending: opaque<PendingSourceLaunch>(),
		request: opaque<LaunchRequest>(),
	},
	ContinuedAfterSetupGuard: { then: opaque<AfterSetupGuard>() },
	// The dialogs.
	ClickedLocateRepositories: {},
	ClickedSetUpRepositories: {},
	ContinuedRepositoryDirectory: { directory: Schema.String },
	CancelledRepositoryDirectory: {},
	CancelledRepositorySources: {},
	SavedRepositorySources: {},
	ConfirmedBypass: {},
	RequestedCloseBypassDialog: {},
	RequestedOpenChangeFastModeDialog: { open: Schema.Boolean },
	ConfirmedFastMode: { dontAskAgain: Schema.Boolean },
	RequestedSaveDraftFromDialog: {},
	RequestedDiscardDraftFromDialog: {},
	RequestedCloseSaveDraftDialog: {},
	RequestedNavigationDecision: { decide: opaque<(blocked: boolean) => void>() },
	// The daemon launcher.
	ClickedLaunchDaemonEntryPoint: {},
	ChangedLaunchModalOpen: { open: Schema.Boolean },
	RequestedLaunchDaemon: {},
	RequestedResetLaunchDaemon: {},
	AppliedLaunchDaemonEvent: { event: opaque<LaunchDaemonEvent>() },
	ChangedVerifiedClaudePath: { path: Schema.NullOr(Schema.String) },
	ChangedTargetHostOnline: { isOnline: Schema.Boolean },
	ExpiredHostWait: {},
	// Commands.
	CompletedValidateInitialDirectory: { valid: Schema.Boolean },
	CompletedValidateWorkingDirectory: { valid: Schema.Boolean },
	CompletedWaitBeforeEditorFocus: {},
})

type Message = typeof DraftLauncherMessage.Type
type Context = Component.Update<Model, Message, never, Props>

// ===== Derived values =====

// A readable name for a host: an alias, else the host name, each with the short id.
const formatHostName = (
	aliases: ReadonlyArray<{ readonly hostId: string; readonly displayName: string }> | undefined,
	host: { host_id: string; host_name: string | null },
) => {
	const shortKey = host.host_id?.substring(0, 6) ?? 'unknown'
	const alias = aliases?.find((candidate) => candidate.hostId === host.host_id)
	if (alias) {
		return `${alias.displayName} (${shortKey})`
	}
	return host.host_name ? `${host.host_name} (${shortKey})` : shortKey
}

const taskOptionsOf = (
	sortedTasks: ReadonlyArray<EditableTask>,
	specificTask:
		| {
				id: string
				name: string
				default_working_directory: string | null
				resource_owner_user_id: string | null
		  }
		| undefined,
) => {
	const options = sortedTasks.map((task) => ({
		id: task.id,
		name: task.name,
		default_working_directory: task.default_working_directory,
		resource_owner_user_id: task.resource_owner_user_id,
	}))
	// If we have a specific task that's not in the list, add it at the top
	if (specificTask && !options.some((task) => task.id === specificTask.id)) {
		return [
			{
				id: specificTask.id,
				name: specificTask.name,
				default_working_directory: specificTask.default_working_directory,
				resource_owner_user_id: specificTask.resource_owner_user_id,
			},
			...options,
		]
	}
	return options
}

// The render body of the React component, as one function of the Model: the view and the handlers read the same values.
const derive = (model: Model) => {
	const { settings, form, selectedTaskId } = model
	const specificTask = model.specificTask?.data?.[0]
	const taskOptions = taskOptionsOf(model.sortedTasks, specificTask)
	const selectedTask = taskOptions.find((task) => task.id === selectedTaskId)
	const selectedTaskFull = model.selectedTask?.data?.[0]
	const selectedTaskSlug = selectedTaskFull?.slug ?? null
	// Project-backed tasks launch through sessions.v2.create: the server places the
	// workspace for this user/host, so the directory field and legacy directory
	// preferences do not apply.
	const selectedTaskWorkspaceId = selectedTaskFull?.workspace_id ?? null
	const isProjectBackedTask = selectedTaskWorkspaceId !== null
	const userSettingsByTaskId = new Map((model.userSettings?.data ?? []).map((row) => [row.task_id, row]))
	const currentWorkingDirectory = form.workingDirectory

	const shouldShowUpdateTaskDirCheckbox =
		selectedTaskId !== null &&
		!isProjectBackedTask &&
		currentWorkingDirectory !== '' &&
		currentWorkingDirectory !== selectedTask?.default_working_directory &&
		model.isWorkingDirValid

	// Ownership-aware checkbox label
	const updateTaskDirCheckboxLabel =
		selectedTask && model.userId && selectedTask.resource_owner_user_id !== model.userId
			? 'Save as my default for this task'
			: "Update task's default working directory"

	// A pi host keeps its own sessions online but starts nothing.
	const hostRows = model.onlineHosts?.data?.filter((host) => !isAttachedSessionsOnly(host))
	const hostsReady = model.onlineHosts?.isReady ?? false

	// The host the form acts against: the user's explicit selection (the form field) when set,
	// otherwise this task's most recently used host when online, then the global last-used host,
	// then the first online host by name.
	const derivedDefaultHostId = (() => {
		if (!hostRows?.length) {
			return ''
		}
		if (selectedTaskId && !model.taskLastUsedHost.isReady) {
			return ''
		}
		const lastUsedHost = model.taskLastUsedHost.hostId
		const taskLastUsedHostIsOnline = Boolean(lastUsedHost && hostRows.some((host) => host.host_id === lastUsedHost))
		if (taskLastUsedHostIsOnline) {
			return lastUsedHost ?? ''
		}
		const lastUsedIsOnline = model.lastUsedHostId && hostRows.some((host) => host.host_id === model.lastUsedHostId)
		return (lastUsedIsOnline ? model.lastUsedHostId : hostRows.find((host) => host.host_id)?.host_id) ?? ''
	})()
	const hostId = form.hostId || derivedDefaultHostId
	const models = model.models

	const selectedTaskUserSettings = selectedTaskId ? userSettingsByTaskId.get(selectedTaskId) : undefined
	const workspaceSetupRows = model.workspaceSetup?.data
	const selectedHostWorkspaceSetup = workspaceSetupRows?.find((setup) => setup.host_id === hostId)
	const selectedHostTaskUserSettings =
		selectedTaskUserSettings?.host_id === hostId ? selectedTaskUserSettings : undefined
	const selectedHostName = hostRows?.find((host) => host.host_id === hostId)?.host_name
	const requiresRepositoryLocations = requiresRepositoryDirectoryForLaunch({
		worktreeTiming: selectedTaskFull?.worktree_timing,
		workspaceSpec: selectedTaskFull?.workspace_spec,
		hasHostSetupRow: selectedHostWorkspaceSetup != null,
	})

	// Project-backed tasks: sessions.v2.create places the workspace itself, so the launcher
	// only needs to know whether this host has repository sources yet and where it will run.
	const projectWorkspace = model.projectWorkspace
	const projectWorkspaceStatus = projectWorkspace?.status ?? null
	const projectSourcesLoading = projectWorkspaceStatus === 'loading'
	const projectNeedsSources = projectWorkspaceStatus === 'needs-sources'
	const projectSourcesChosen = projectWorkspaceStatus === 'sources-chosen'
	// The banner only matters before this host has a workspace for the task.
	const showProjectSetupBanner = projectNeedsSources || projectSourcesChosen
	const projectSetupCopy = projectWorkspaceSetupCopy(projectSourcesChosen, projectWorkspace?.sourceSummary ?? null)

	const legacyWorkspaceSpec = selectedTaskFull?.workspace_spec ?? null
	const legacyPlannedDirectory =
		selectedTaskFull?.worktree_timing === 'now' && legacyWorkspaceSpec
			? getPrimaryTargetDirectory(legacyWorkspaceSpec)
			: null
	const plannedWorkspaceDirectory = legacyPlannedDirectory ?? projectWorkspace?.plannedDirectory ?? null
	// A project-backed task ignores the typed directory; show only where the session will run.
	const displayedWorkingDirectory = isProjectBackedTask
		? (plannedWorkspaceDirectory ?? '')
		: resolveEffectiveDraftWorkingDirectory(currentWorkingDirectory, plannedWorkspaceDirectory)
	// Until the task is set up on this host there is no folder to show; the setup banner explains why.
	const hideWorkingDirectory = isProjectBackedTask && plannedWorkspaceDirectory === null

	// Launch choices prefer declared workspace shape plus current-host materialization.
	// workspace_state remains only for tasks created before workspace_spec existed.
	const workspaceLaunchChoices = deriveWorkspaceLaunchChoices({
		workspaceView: null,
		workspaceSpec: selectedTaskFull?.workspace_spec ?? null,
		workspaceSetupState: selectedHostWorkspaceSetup?.workspace_setup_state ?? null,
		workspaceState: selectedTaskFull?.workspace_state ?? null,
		userWorkspaceBaseDirectory: selectedHostTaskUserSettings?.workspace_base_directory ?? null,
		homeDirectory: model.homeDirectory,
	})

	// Colocated detection: true when selected host is the local desktop machine
	const isColocated = isColocatedHost(model.localHostId, hostId)

	// Compute effort + fast-mode capability from current agent/provider/model
	const availableCodingAgent =
		settings.useFoldCodingAgent && form.codingAgent === 'codelayer' ? 'fold' : form.codingAgent
	const draftAgentOptions: StatusBarAgentOption[] = [
		{ agent: 'claude', provider: 'anthropic', label: 'Claude Code' },
		settings.useFoldCodingAgent
			? { agent: 'fold', provider: 'codex', label: 'Codex' }
			: { agent: 'codelayer', provider: 'codex', label: 'Codex' },
	]
	if (settings.useFoldCodingAgent) {
		draftAgentOptions.push({ agent: 'fold', provider: 'xai', label: 'xAI' })
	}

	const watchedModelCapabilities = models.capabilitiesOf({
		agent: availableCodingAgent,
		provider: form.provider,
		model: form.model,
	})
	const effortCapability = watchedModelCapabilities.effort
	const fastModeCapability = watchedModelCapabilities.fastMode
	// Effort and fast mode are derived from the current agent/provider/model capability rather than
	// synced into the form via effects. The `effort`/`fastMode` form fields hold only explicit user
	// choices; these derived values drive both the controls and the launch payload.
	// - Unsupported model: effort is undefined.
	// - Supported model + effort missing or invalid: fall back to the agent's configured default.
	const selectedEffort = !effortCapability.supported
		? undefined
		: form.effort === undefined || !(effortCapability.levels as string[]).includes(form.effort)
			? getConfiguredDefaultEffort(settings, availableCodingAgent, form.provider, form.model, models)
			: form.effort
	const configuredFastMode = getConfiguredDefaultFastMode(
		settings,
		availableCodingAgent,
		form.provider,
		form.model,
		models,
	)
	const selectedFastMode = fastModeCapability.supported
		? (form.fastMode ?? configuredFastMode ?? false)
		: (form.fastMode ?? false)
	// What a launch or a saved draft carries for fast mode.
	const payloadFastMode = fastModeCapability.supported ? (form.fastMode ?? configuredFastMode) : undefined

	const selectedRepositoryDirectory =
		model.repositoryDirectorySelection?.taskId === selectedTaskId &&
		model.repositoryDirectorySelection?.hostId === hostId
			? model.repositoryDirectorySelection?.directory
			: undefined
	const repositoryLocationMissing =
		(requiresRepositoryLocations && !selectedRepositoryDirectory) || projectNeedsSources
	const showLegacySetupBanner = requiresRepositoryLocations && legacyWorkspaceSpec !== null
	const legacySetupCopy = legacyWorkspaceSetupCopy(
		legacyWorkspaceSpec?.repos.length ?? 0,
		selectedRepositoryDirectory,
	)
	const setupHostName = selectedHostName || 'this host'
	// The directory field is read-only and labelled as the session's directory whenever the
	// launch creates it rather than reading it from the form.
	const usesPlannedDirectory = requiresRepositoryLocations || isProjectBackedTask
	const explainPlannedDirectory = requiresRepositoryLocations || showProjectSetupBanner

	const hasHosts = hostRows?.some((host) => host.host_id) ?? false
	const isContentEmpty = !form.text
	const submitDisabled =
		(!isProjectBackedTask && !plannedWorkspaceDirectory && !form.workingDirectory) ||
		isContentEmpty ||
		!hostId ||
		model.pendingUploadCount > 0 ||
		repositoryLocationMissing ||
		projectSourcesLoading

	const launchDaemonState = launchDaemonView(model.launchDaemon, model.isTargetHostOnline)
	const sendMessageShortcutLabel = formatShortcut(resolveKeybindingDisplay(settings.sendMessageKeybinding))

	return {
		specificTask,
		taskOptions,
		selectedTask,
		selectedTaskFull,
		selectedTaskSlug,
		selectedTaskWorkspaceId,
		isProjectBackedTask,
		userSettingsByTaskId,
		currentWorkingDirectory,
		shouldShowUpdateTaskDirCheckbox,
		updateTaskDirCheckboxLabel,
		hostRows,
		hostsReady,
		derivedDefaultHostId,
		hostId,
		models,
		selectedTaskUserSettings,
		workspaceSetupRows,
		selectedHostName,
		requiresRepositoryLocations,
		projectWorkspace,
		projectNeedsSources,
		showProjectSetupBanner,
		projectSetupCopy,
		legacyWorkspaceSpec,
		plannedWorkspaceDirectory,
		displayedWorkingDirectory,
		hideWorkingDirectory,
		workspaceLaunchChoices,
		isColocated,
		availableCodingAgent,
		draftAgentOptions,
		effortCapability,
		fastModeCapability,
		selectedEffort,
		selectedFastMode,
		payloadFastMode,
		selectedRepositoryDirectory,
		repositoryLocationMissing,
		showLegacySetupBanner,
		legacySetupCopy,
		setupHostName,
		usesPlannedDirectory,
		explainPlannedDirectory,
		hasHosts,
		submitDisabled,
		launchDaemonState,
		sendMessageShortcutLabel,
	}
}

type Derived = ReturnType<typeof derive>

// Determine if we should prompt user to save draft before navigating away
// Logic:
// - If editing existing draft (draftId set): auto-save, don't prompt
// - If taskId query param was set: prompt if task changed OR title/prompt non-empty
// - If taskId query param was NOT set: prompt if task selected OR title/prompt non-empty
const shouldPromptSave = (model: Model, props: Props): 'auto-save' | 'prompt' | 'none' => {
	const current = model.form
	const hasTitle = current.title.trim() !== ''
	const hasPrompt = current.text.trim() !== ''
	const hasTask = model.selectedTaskId !== null

	// Editing existing draft - auto-save without prompting
	if (props.draftId) {
		const hasAnyContent = hasTitle || hasPrompt || hasTask
		return hasAnyContent ? 'auto-save' : 'none'
	}

	// taskId query param was set - check if user changed task or added content
	if (props.taskId) {
		const taskChanged = model.selectedTaskId !== props.taskId
		if (taskChanged || hasTitle || hasPrompt) {
			return 'prompt'
		}
		return 'none'
	}

	// No taskId query param - check if any content exists
	if (hasTask || hasTitle || hasPrompt) {
		return 'prompt'
	}

	return 'none'
}

// ===== Commands =====

const ShowError = Command.make('app/draftLauncher/ShowError', { args: { message: Schema.String } }, ({ message }) =>
	Effect.sync(() => {
		toast.error(message)
		return Component.noop
	}),
)

// `useLocalStorage(key)`'s setter.
const StoreValue = Command.make(
	'app/draftLauncher/StoreValue',
	{ args: { key: Schema.String, value: opaque<unknown>() } },
	({ key, value }) =>
		Effect.sync(() => {
			writeStoredJson(key, value)
			return Component.noop
		}),
)

// The mount effect that checks a pre-populated working directory once, so the "update task default" checkbox can decide
// whether to show. It stops with the component, as the effect's `cancelled` flag did.
const ValidateInitialDirectory = Command.make(
	'app/draftLauncher/ValidateInitialDirectory',
	{ args: { path: Schema.String } },
	({ path }) =>
		Effect.tryPromise(() => validateDirectoryExists(path)).pipe(
			Effect.match({
				onSuccess: (validation) =>
					DraftLauncherMessage.CompletedValidateInitialDirectory({ valid: validation.valid }),
				onFailure: () => Component.noop,
			}),
		),
)

// Validate working directory on blur (triggered from DirectorySearchInputWithFilesystem).
const ValidateWorkingDirectory = Command.make(
	'app/draftLauncher/ValidateWorkingDirectory',
	{ args: { path: Schema.String } },
	({ path }) =>
		Effect.tryPromise(() => validateDirectoryExists(path)).pipe(
			Effect.match({
				onSuccess: (validation) =>
					DraftLauncherMessage.CompletedValidateWorkingDirectory({ valid: validation.valid }),
				onFailure: () => Component.noop,
			}),
		),
)

// Auto-focus the editor on mount: cursor at end when continuing from a prompt/slash command, at start for fresh drafts.
const WaitBeforeEditorFocus = Command.make('app/draftLauncher/WaitBeforeEditorFocus', {}, () =>
	Effect.sleep('100 millis').pipe(Effect.as(DraftLauncherMessage.CompletedWaitBeforeEditorFocus())),
)

// `guardSetup(...)`: `onContinue` may run at once or after the setup dialog, so the Command stays open until then.
const GuardCodingAgentSetup = Command.make(
	'app/draftLauncher/GuardCodingAgentSetup',
	{
		args: {
			agent: Schema.Literals(['codelayer', 'fold']),
			provider: opaque<ProviderType>(),
			host: Schema.NullOr(opaque<CodingAgentSetupHost>()),
			then: opaque<AfterSetupGuard>(),
		},
		stream: true,
	},
	({ agent, provider, host, then }) =>
		Stream.callback<Message>((queue) =>
			guardCodingAgentSetup({
				agent,
				provider,
				host,
				onContinue: () => {
					Queue.offerUnsafe(queue, DraftLauncherMessage.ContinuedAfterSetupGuard({ then }))
					Queue.endUnsafe(queue)
				},
				onCancel: () => {
					Queue.endUnsafe(queue)
				},
			}),
		),
)

// `handleExit`.
const ExitToSessions = Command.make('app/draftLauncher/ExitToSessions', {}, () =>
	navigate({ to: '/sessions' }).pipe(Effect.as(Component.noop)),
)

// The escape hotkey: blur what has focus, else leave. The draft navigation blocker intercepts the leave and handles
// auto-save / the save prompt as needed.
const HandleEscape = Command.make('app/draftLauncher/HandleEscape', {}, () =>
	Effect.sync(() => {
		const activeEl = document.activeElement
		const isBodyOrNull = !activeEl || activeEl === document.body

		if (!isBodyOrNull && activeEl instanceof HTMLElement) {
			// Something is focused - blur it
			activeEl.blur()
		} else {
			readRouter().history.back()
		}
		return Component.noop
	}),
)

// `router.history.back()`.
const GoBack = Command.make('app/draftLauncher/GoBack', {}, () =>
	Effect.sync(() => {
		readRouter().history.back()
		return Component.noop
	}),
)

const ConfirmFastModeToggle = Command.make(
	'app/draftLauncher/ConfirmFastModeToggle',
	{ args: { dontAskAgain: Schema.Boolean } },
	({ dontAskAgain }) => confirmFastModeToggle(dontAskAgain, Effect.void).pipe(Effect.as(Component.noop)),
)

// `commandAndClose(item)` and `continueQuery(text)` of the file mention hook.
const CompleteFileMention = Command.make(
	'app/draftLauncher/CompleteFileMention',
	{
		args: {
			props: Schema.NullOr(opaque<FileMentionSuggestionProps>()),
			item: opaque<{ id: string; label: string; isDirectory: boolean; isArtifact: boolean }>(),
		},
	},
	({ props, item }) => commandAndClose(props, item).pipe(Effect.as(Component.noop)),
)

const ContinueFileMention = Command.make(
	'app/draftLauncher/ContinueFileMention',
	{ args: { props: Schema.NullOr(opaque<FileMentionSuggestionProps>()), text: Schema.String } },
	({ props, text }) => continueQuery(props, text).pipe(Effect.as(Component.noop)),
)

// One upload of `useFileUpload`; it never fails.
const UploadFile = Command.make(
	'app/draftLauncher/UploadFile',
	{
		args: {
			taskId: Schema.String,
			taskSlug: Schema.String,
			editor: Schema.NullOr(opaque<Editor>()),
			file: Schema.instanceOf(File),
			fileName: Schema.String,
		},
	},
	({ taskId, taskSlug, editor, file, fileName }) =>
		uploadFile({ taskId, taskSlug, editorRef: editorRefOf(editor), file, fileName }).pipe(
			Effect.map((outcome) => DraftLauncherMessage.CompletedUploadFile({ outcome })),
		),
)

// The hook's `editorRef`: a ref to the editor the form reported.
const editorRefOf = (editor: Editor | null): NonNullable<UseFileUploadOptions['editorRef']> => ({
	current: { editor },
})

// What `useFileMentionSuggestion` built with `useMemo` on `enabled`: it is made where its handlers can send messages.
const fileMentionSuggestionStream = (enabled: boolean, keyHandle: FileMentionKeyHandle): Stream.Stream<Message> =>
	Stream.callback<Message>((queue) =>
		Effect.sync(() => {
			const send = (message: Message) => {
				Queue.offerUnsafe(queue, message)
			}
			send(
				DraftLauncherMessage.CreatedFileMentionSuggestion({
					suggestion: fileMentionSuggestion(enabled, {
						started: (props) => send(DraftLauncherMessage.StartedFileMention({ props })),
						updated: (props) => send(DraftLauncherMessage.UpdatedFileMention({ props })),
						exited: () => send(DraftLauncherMessage.ExitedFileMention()),
						escaped: () => send(DraftLauncherMessage.EscapedFileMention()),
						dropdownKeyDown: (event) => keyHandle.current?.onKeyDown({ event }) ?? false,
					}),
				}),
			)
		}),
	)

// `useBlocker({ shouldBlockFn, enableBeforeUnload: false })`: one decision at a time, and a move out of a not-found page is never blocked.
// Launching navigates to the new session; that is never blocked, so the flag is read in the router's own call.
const navigationDecisionStream = (launchingRef: { current: boolean }): Stream.Stream<Message> =>
	Stream.callback<Message>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const router = readRouter()
				const latch = createNavigationDecisionLatch()
				const isNotFound = (location: Parameters<typeof router.parseLocation>[0]) =>
					router.getMatchedRoutes(router.parseLocation(location).pathname)[2] === undefined
				return router.history.block({
					blockerFn: ({ currentLocation, nextLocation }) => {
						if (launchingRef.current) {
							return false
						}
						if (isNotFound(currentLocation) && !isNotFound(nextLocation)) {
							return false
						}
						return latch.run(
							() =>
								new Promise<boolean>((resolve) => {
									Queue.offerUnsafe(
										queue,
										DraftLauncherMessage.RequestedNavigationDecision({ decide: resolve }),
									)
								}),
						)
					},
					enableBeforeUnload: false,
				})
			}),
			(unblock) => Effect.sync(unblock),
		),
	)

// `createSessionActions(...)` over what the app's providers hold now.
const launchSessionActionsOf = (userId: string | null, dbOrganizationId: string | null) => {
	const sync = readBridge(SyncBridge)
	const syncInternal = readBridge(SyncInternalBridge)
	if (sync === null || syncInternal === null) {
		throw new Error('useSync must be used within a SyncProvider')
	}
	const { client } = readApi()
	return createSessionActions(
		sync.sessionsCollection,
		{
			sessions: {
				update: (input) => client.sessions.update(input),
				continue: (input) => client.sessions.continue(input),
				interrupt: (input) => client.sessions.interrupt(input),
			},
		},
		userId ?? '',
		dbOrganizationId ?? '',
		sync.eventsCollection,
		sync.tasksCollection,
		{
			launch: (input) => client.sessions.launch(input),
			create: (input) => client.sessions.create(input),
			fork: (input) => client.sessions.fork(input),
			handoff: (input) => client.sessions.handoff(input, { context: { silent: true } }),
			createV2: (input) => client.sessions.v2.create(input),
		},
		syncInternal.confirmTx.sessions,
	)
}

class Rejected extends Data.TaggedError('Rejected')<{ readonly cause: unknown }> {}

type Rejection = Rejected | ORPCError<string, unknown>

// A rejection of the awaited work. An oRPC error stays as it is: the repository-sources check reads it.
const rejectedOf = (cause: unknown): Rejection => (cause instanceof ORPCError ? cause : new Rejected({ cause }))

const causeOf = (error: Rejection): unknown => (error instanceof Rejected ? error.cause : error)

const errorOf = (cause: unknown): Error => (cause instanceof Error ? cause : new Error(String(cause)))

// The launch, from validation of the directory to the navigation to the new session. It tells the component what it
// does as it goes. Whatever follows the navigation outlives the component, so it runs detached.
const launchEffect = (request: LaunchRequest, emit: (message: Message) => void) =>
	Effect.gen(function* () {
		const { data, hostId, selectedTaskId, isProjectBackedTask, launchWorkingDirectory } = request

		// Validate working directory exists before launching — only for colocated (local) hosts
		if (request.ids === null && request.isColocated && !request.isWorkspaceNowTask && !isProjectBackedTask) {
			const validation = yield* Effect.tryPromise({
				try: () => validateDirectoryExists(data.workingDirectory),
				catch: rejectedOf,
			})
			if (!validation.valid) {
				toast.error(validation.error ?? 'Working directory does not exist')
				return
			}
		}

		const sessionId = request.ids?.sessionId ?? request.draftId ?? uuidv7()
		const eventId = request.ids?.eventId ?? uuidv7()
		const ids = { sessionId, eventId }
		const launchParams = {
			id: sessionId,
			eventId,
			draftId: request.draftId ?? undefined,
			taskId: selectedTaskId,
			workspaceId: request.workspaceId,
			title: data.title || null,
			text: data.text,
			workingDirectory: launchWorkingDirectory,
			repositoryDirectory: request.repositoryDirectory,
			hostId,
			codingAgent: request.codingAgent,
			provider: request.provider,
			model: data.model,
			effort: request.selectedEffort,
			fastMode: request.fastMode,
			permissionsMode: request.permissionsMode,
			updateTaskDefaultWorkingDirectory: request.updateTaskDir,
		} as const

		const resolveDeliveredDiffComments = Effect.suspend(() => {
			const rootIds = request.diffCommentRootIds
			if (request.diffCommentDeliveryMode !== 'send-and-resolve' || !selectedTaskId || !rootIds?.length) {
				return Effect.void
			}
			return Effect.tryPromise({
				try: async () => {
					const response = await readApi().client.diffComments.resolveBatch({
						taskId: selectedTaskId,
						rootCommentIds: [...rootIds],
					})
					const syncInternal = readBridge(SyncInternalBridge)
					await syncInternal?.confirmTx.diffComments(response.transactionId)
				},
				catch: rejectedOf,
			}).pipe(
				Effect.catch((error) =>
					Effect.sync(() => {
						toast.error('Session started, but diff comments could not be resolved')
						captureException(errorOf(causeOf(error)), {
							extra: { action: 'resolveDeliveredDiffComments', taskId: selectedTaskId },
						})
					}),
				),
			)
		})

		const launchValidatedSession = Effect.gen(function* () {
			request.launchingRef.current = true
			emit(DraftLauncherMessage.StartedLaunch())
			const { launchSession } = launchSessionActionsOf(request.userId, request.dbOrganizationId)
			const transaction = launchSession(launchParams)
			if (isProjectBackedTask) {
				yield* Effect.tryPromise({ try: () => transaction.isPersisted.promise, catch: rejectedOf }).pipe(
					Effect.tapError(() =>
						Effect.sync(() => {
							request.launchingRef.current = false
							emit(DraftLauncherMessage.FailedLaunch())
						}),
					),
				)
			}

			// Save working directory preferences (legacy directory-backed tasks only)
			yield* Effect.sync(() => {
				if (selectedTaskId && launchWorkingDirectory && !isProjectBackedTask) {
					setLastSessionWorkingDir(hostId, selectedTaskId, launchWorkingDirectory)
				}
				writeStoredJson(LAST_USED_HOST_KEY, hostId)
			})

			if (
				request.updateTaskDir &&
				!isProjectBackedTask &&
				selectedTaskId &&
				data.workingDirectory &&
				request.mayUpdateTaskDefaultDirectory
			) {
				yield* Effect.sync(() => {
					const sync = readBridge(SyncBridge)
					if (sync === null) {
						return
					}
					const { updateDefaultWorkingDirectory } = taskSettingsActionsOf({
						task: request.selectedTask,
						userId: request.userId ?? undefined,
						userSettings: request.selectedTaskUserSettings,
						taskUserSettingsCollection: sync.taskUserSettingsCollection,
						tasksCollection: sync.tasksCollection,
						api: { tasks: readApi().client.tasks },
					})
					const taskTransaction = updateDefaultWorkingDirectory({
						taskId: selectedTaskId,
						defaultWorkingDirectory: data.workingDirectory.trim(),
					})
					taskTransaction.isPersisted.promise.catch((error) => {
						toast.error('Failed to update task default directory')
						captureException(error, {
							extra: { action: 'updateTaskDefaultWorkingDirectory', taskId: selectedTaskId },
						})
					})
				})
			}

			emit(DraftLauncherMessage.ResetForm())
			yield* Effect.forkDetach(navigate({ to: '/sessions/$sessionId', params: { sessionId }, replace: true }))
			if (isProjectBackedTask) {
				yield* Effect.forkDetach(resolveDeliveredDiffComments)
			} else {
				yield* Effect.forkDetach(
					Effect.tryPromise({ try: () => transaction.isPersisted.promise, catch: rejectedOf }).pipe(
						Effect.andThen(resolveDeliveredDiffComments),
						Effect.catch((error) =>
							Effect.sync(() => {
								const cause = causeOf(error)
								toast.error(cause instanceof Error ? cause.message : 'Failed to launch session')
								captureException(cause, {
									extra: { action: 'launchSession', sessionId, taskId: selectedTaskId },
								})
							}),
						),
					),
				)
			}
		})

		if (isProjectBackedTask && selectedTaskId) {
			const outcome = yield* guardProjectSessionLaunch({
				taskId: selectedTaskId,
				hostId,
				launch: launchValidatedSession,
			})
			LaunchGuardOutcome.$match(outcome, {
				Launched: () => undefined,
				NeedsSources: ({ pending }) =>
					emit(DraftLauncherMessage.NeedsRepositorySources({ pending, request: { ...request, ids } })),
			})
			return
		}
		yield* launchValidatedSession
	})

const LaunchSession = Command.make(
	'app/draftLauncher/LaunchSession',
	{ args: { request: opaque<LaunchRequest>() }, stream: true },
	({ request }) =>
		Stream.callback<Message>((queue) =>
			launchEffect(request, (message) => {
				Queue.offerUnsafe(queue, message)
			}).pipe(
				// The React handler rejected without a toast; the failure is only logged.
				Effect.catch((error) => Effect.logError('Launching the session failed', error)),
				Effect.andThen(
					Effect.sync(() => {
						Queue.endUnsafe(queue)
					}),
				),
				Effect.forkScoped,
			),
		),
)

// `handleSaveDraft`. `decide` is the blocked navigation that waits for the save, when there is one.
const SaveDraft = Command.make(
	'app/draftLauncher/SaveDraft',
	{
		args: {
			request: opaque<DraftSaveRequest>(),
			navigateBack: Schema.Boolean,
			decide: Schema.NullOr(opaque<(blocked: boolean) => void>()),
		},
	},
	({ request, navigateBack, decide }) =>
		Effect.tryPromise({
			try: async () => {
				const { client } = readApi()
				const { values, draftId, selectedTaskId, hostId, useFoldCodingAgent } = request
				const codingAgent = values.codingAgent
				const persistedCodingAgent: CodingAgent = resolveNewCodexBackend({ codingAgent, useFoldCodingAgent })
				const provider: ProviderType =
					codingAgent === 'codelayer' || codingAgent === 'fold'
						? getCodelayerProviderForLaunch(values.provider, useFoldCodingAgent)
						: 'anthropic'

				if (draftId) {
					// Updating existing draft
					logger.debug('Updating existing draft.....')
					await client.sessions.update({
						sessionId: draftId,
						taskId: selectedTaskId,
						title: values.title || undefined,
						prompt: values.text,
						workingDirectory: values.workingDirectory.trim(),
						hostId: hostId || null,
						codingAgent: persistedCodingAgent,
						provider,
						model: values.model,
						effort: request.selectedEffort,
						fastMode: request.fastMode,
						permissionsMode: request.permissionsMode,
					})
					logger.debug('Draft updated!')
					toast.success('Draft saved!')
				} else {
					// Creating new draft - full field support
					logger.debug('Creating new draft.....')
					await client.sessions.create({
						taskId: selectedTaskId,
						title: values.title || null,
						prompt: values.text,
						workingDirectory: values.workingDirectory.trim(),
						hostId: hostId || null,
						codingAgent: persistedCodingAgent,
						provider,
						model: values.model,
						permissionsMode: request.permissionsMode,
						status: 'draft',
					})
					logger.debug('Draft created!')
					toast.success('Draft saved!')
				}
				if (navigateBack) {
					readRouter().history.back()
				}
			},
			catch: rejectedOf,
		}).pipe(
			Effect.catch((error) =>
				Effect.sync(() => {
					toast.error('Failed to save draft')
					logger.error('Save draft error:', causeOf(error))
					captureException(errorOf(causeOf(error)), {
						tags: { action: 'saveDraft' },
						extra: { taskId: request.selectedTaskId, draftId: request.draftId },
					})
				}),
			),
			Effect.map(() => {
				decide?.(false)
				return Component.noop
			}),
		),
)

// The blocked navigation, with nothing to wait for.
const AllowNavigation = Command.make(
	'app/draftLauncher/AllowNavigation',
	{ args: { decide: opaque<(blocked: boolean) => void>(), blocked: Schema.Boolean } },
	({ decide, blocked }) =>
		Effect.sync(() => {
			decide(blocked)
			return Component.noop
		}),
)

// `useLaunchDaemon(...).launch`, after its guard: every output line as it happens.
const LaunchLocalDaemon = Command.make(
	'app/draftLauncher/LaunchLocalDaemon',
	{
		args: {
			options: opaque<UseLaunchDaemonOptions>(),
			verifiedClaudePath: Schema.NullOr(Schema.String),
		},
		stream: true,
	},
	({ options, verifiedClaudePath }) =>
		launchDaemon({ options, verifiedClaudePath }).pipe(
			Stream.map((event) => DraftLauncherMessage.AppliedLaunchDaemonEvent({ event })),
		),
)

// ===== Update helpers =====

// The daemon launcher's state, with the online signal of its target: the hook read it for the new host from scratch, so
// it is offline until the host is seen, and online while there is no target.
const launchDaemonPatch = (state: LaunchDaemonState): Partial<Model> => ({
	launchDaemon: state,
	isTargetHostOnline: state.targetHostId === null,
})

// A patch of the Model, for the helpers that decide several fields at once.
const applyPatch = ($: Context, fields: Partial<Model>) => $.set({ ...$.model, ...fields })

// The editor command of a request: a new id each time.
const editorCommandOf = (model: Model, action: EditorCommand['action']): EditorCommand => ({
	id: (model.editorCommand?.id ?? 0) + 1,
	action,
})

// `applyPermissionsModeForSelectedModel`: the selected model can promote or repair the permission mode.
const permissionsChangeFor = (
	model: Model,
	derived: Derived,
	provider: ProviderType,
	selectedModel: ModelType,
): PermissionsMode | null => {
	const result = resolvePermissionsModeForSelectedModel({
		model: selectedModel,
		currentPermissionsMode: model.permissionsMode,
		autoMode: derived.models.capabilitiesOf({
			agent: derived.availableCodingAgent,
			provider,
			model: selectedModel,
		}).autoMode,
	})
	return result.changed ? result.nextPermissionsMode : null
}

// `commitAgentChange(value)`.
const agentChangePatch = (model: Model, agent: LaunchAgentType): Partial<Model> => {
	const provider = getDefaultProvider(model.settings, agent)
	const defaultModel = getDefaultModel(model.settings, agent, provider)
	return {
		form: withLaunchConfiguration(
			model.settings,
			{ ...model.form, codingAgent: agent },
			agent,
			provider,
			defaultModel,
			model.models,
		),
	}
}

// `commitHostChange(nextHostId)`.
const hostChangePatch = (model: Model, derived: Derived, nextHostId: string): Partial<Model> => {
	const { selectedTask } = derived
	const rememberedDirectory = model.selectedTaskId ? getLastSessionWorkingDir(nextHostId, model.selectedTaskId) : null
	const fallback = rememberedDirectory ?? model.settings.defaultDirectory ?? ''
	const nextDirectory = selectedTask
		? (rememberedDirectory ??
			resolveHostScopedTaskDirectory({
				taskOwnerUserId: selectedTask.resource_owner_user_id,
				userId: model.userId ?? undefined,
				hostId: nextHostId,
				userSettings: derived.selectedTaskUserSettings,
				setupRows: derived.workspaceSetupRows ?? [],
				plannedWorkspaceDirectory: derived.plannedWorkspaceDirectory,
				fallback:
					selectedTask.resource_owner_user_id === model.userId
						? (selectedTask.default_working_directory ?? fallback)
						: fallback,
			}))
		: fallback
	return { form: { ...model.form, hostId: nextHostId, workingDirectory: nextDirectory } }
}

// `handleTaskChange(newTaskId)`: auto-fill the working directory only when the user actively selects a different task
// and has not been given an explicit initial value.
const taskChangePatch = (model: Model, props: Props, derived: Derived, newTaskId: string | null): Partial<Model> => {
	const selected: Partial<Model> = { selectedTaskId: newTaskId }
	if (!newTaskId) {
		return selected
	}
	const sync = hasBridge(SyncBridge) ? readBridge(SyncBridge) : null
	const fullTask = sync?.tasksCollection.state.get(newTaskId)
	const withDirectory = (workingDirectory: string): Partial<Model> => ({
		...selected,
		form: { ...model.form, workingDirectory },
	})
	if (fullTask?.worktree_timing === 'now' && fullTask.workspace_spec) {
		return withDirectory(getPrimaryTargetDirectory(fullTask.workspace_spec))
	}

	// The working directory field is only ever set through `setValue` without `shouldDirty`, so it never reads as dirty.
	if (props.initialWorkingDirectory) {
		return selected
	}
	const option = derived.taskOptions.find((task) => task.id === newTaskId)
	if (!option) {
		return selected
	}
	const rememberedDirectory = derived.hostId ? getLastSessionWorkingDir(derived.hostId, newTaskId) : null
	if (rememberedDirectory) {
		return withDirectory(rememberedDirectory)
	}
	if (option.resource_owner_user_id === model.userId) {
		// Owner: use the task's default working directory
		return option.default_working_directory ? withDirectory(option.default_working_directory) : selected
	}
	const directory = resolveHostScopedTaskDirectory({
		taskOwnerUserId: option.resource_owner_user_id,
		userId: model.userId ?? undefined,
		hostId: derived.hostId,
		userSettings: derived.userSettingsByTaskId.get(newTaskId),
		setupRows: derived.workspaceSetupRows ?? [],
		fallback: model.settings.defaultDirectory ?? '',
	})
	return directory ? withDirectory(directory) : selected
}

const launchRequestOf = (model: Model, props: Props, derived: Derived, data: LaunchFormInput): LaunchRequest => {
	const codingAgent = data.codingAgent
	const provider: ProviderType =
		codingAgent === 'codelayer' || codingAgent === 'fold'
			? getCodelayerProviderForLaunch(data.provider, model.settings.useFoldCodingAgent)
			: 'anthropic'
	const workspaceSpec = derived.selectedTaskFull?.workspace_spec ?? null
	return {
		data,
		hostId: derived.hostId,
		codingAgent,
		provider,
		selectedEffort: derived.selectedEffort,
		fastMode: derived.payloadFastMode,
		permissionsMode: model.permissionsMode,
		draftId: props.draftId,
		selectedTaskId: model.selectedTaskId,
		workspaceId: derived.selectedTaskWorkspaceId,
		repositoryDirectory: derived.selectedRepositoryDirectory,
		launchWorkingDirectory: resolveEffectiveDraftWorkingDirectory(
			data.workingDirectory,
			derived.plannedWorkspaceDirectory,
		).trim(),
		isColocated: derived.isColocated,
		isWorkspaceNowTask: workspaceSpec !== null && derived.selectedTaskFull?.worktree_timing === 'now',
		isProjectBackedTask: derived.isProjectBackedTask,
		updateTaskDir: model.updateTaskDir,
		mayUpdateTaskDefaultDirectory: derived.specificTask?.resource_owner_user_id === model.userId,
		selectedTask: derived.selectedTaskFull,
		selectedTaskUserSettings: derived.selectedTaskUserSettings,
		diffCommentDeliveryMode: props.diffCommentDeliveryMode,
		diffCommentRootIds: props.diffCommentRootIds,
		userId: model.userId,
		dbOrganizationId: model.dbOrganizationId,
		launchingRef: model.launchingRef,
		ids: null,
	}
}

const draftSaveRequestOf = (model: Model, props: Props, derived: Derived): DraftSaveRequest => ({
	values: model.form,
	draftId: props.draftId,
	selectedTaskId: model.selectedTaskId,
	hostId: derived.hostId,
	useFoldCodingAgent: model.settings.useFoldCodingAgent,
	selectedEffort: derived.selectedEffort,
	fastMode: derived.payloadFastMode,
	permissionsMode: model.permissionsMode,
})

// The schema `handleSubmit`'s resolver checked: project-backed tasks need no typed directory.
const launchSchemaFor = (isProjectBackedTask: boolean) =>
	isProjectBackedTask ? LaunchFormSchema.extend({ workingDirectory: z.string() }) : LaunchFormSchema

// `form.handleSubmit(onSubmit)` up to the launch: validate, then the checks of `onSubmit` that need no I/O.
const submit = ($: Context) => {
	const derived = derive($.model)
	const parsed = launchSchemaFor(derived.isProjectBackedTask).safeParse($.model.form)
	if (!parsed.success) {
		return $.model
	}
	// Guard the editor's Mod-Enter submit path: hostId is no longer a required form field (it's
	// derived), so enforce an effective host here. The submit button is already disabled in this
	// state via submitDisabled.
	if (!derived.hostId) {
		return $.run(ShowError.make({ message: 'Please select a host' }))
	}
	if (derived.repositoryLocationMissing) {
		return $.evolve(
			derived.projectNeedsSources
				? { repositorySourceDialogOpen: true }
				: { repositoryDirectoryDialogOpen: true },
		)
	}
	return $.run(LaunchSession.make({ request: launchRequestOf($.model, $.props, derived, parsed.data) }))
}

// `handleToggleBypass`.
const toggleBypass = ($: Context) => {
	if ($.model.permissionsMode === 'bypass') {
		return $.evolve({ permissionsMode: 'default', storedPermissionsMode: 'default' }).run(
			StoreValue.make({ key: DRAFT_LAUNCHER_PERMISSIONS_MODE_KEY, value: 'default' }),
		)
	}
	return $.evolve({ bypassDialogOpen: true })
}

// `handlePermissionModeChange(mode)`.
const changePermissionMode = ($: Context, mode: PermissionsModeNoBypass) =>
	$.evolve({ permissionsMode: mode, storedPermissionsMode: mode }).run(
		StoreValue.make({ key: DRAFT_LAUNCHER_PERMISSIONS_MODE_KEY, value: mode }),
	)

// `handleDiscard` then `handleExit`.
const discardAndExit = ($: Context) => {
	const { model } = $
	const derived = derive(model)
	const codingAgent = getDefaultCodingAgent(model.settings)
	const reset = { ...model.defaultForm, codingAgent }
	return $.evolve({
		form: derived.derivedDefaultHostId ? { ...reset, hostId: derived.derivedDefaultHostId } : reset,
		content: null,
		// Reset controls to their persisted defaults.
		permissionsMode: model.storedPermissionsMode,
	}).run(ExitToSessions.make())
}

// `uploadFiles(files)`: gives each file a name that is free among the task's artifacts and the names already reserved.
const uploadFiles = ($: Context, files: ReadonlyArray<File>) => {
	const derived = derive($.model)
	const taskId = $.model.selectedTaskId ?? ''
	const taskSlug = derived.selectedTaskSlug ?? ''
	const plan = planFileUploads({
		files,
		artifactFileNames: $.model.taskArtifacts.map((artifact) => artifact.file_name),
		reservedFileNames: $.model.reservedFileNames.get(taskId) ?? [],
	})
	const editorRef = editorRefOf($.model.editor)
	const started = plan.uploads.filter(
		({ file }) => uploadDecision({ taskId, taskSlug, editorRef, file }) === 'upload',
	).length
	let step = $.evolve({
		reservedFileNames: (reserved) => new Map(reserved).set(taskId, plan.reservedFileNames),
		pendingUploadCount: (count) => count + started,
	})
	for (const { file, fileName } of plan.uploads) {
		step = step.run(UploadFile.make({ taskId, taskSlug, editor: $.model.editor, file, fileName }))
	}
	return step
}

// ===== The component =====

export const DraftLauncher = Html.component({
	name: 'DraftLauncher',
	props: DraftLauncherProps,
	model: DraftLauncherModel,
	message: DraftLauncherMessage,
}).make({
	init: ($) => {
		const props = $.props
		const settings = settingsOf(useSettingsStore.getState())
		const sync = hasBridge(SyncBridge) ? readBridge(SyncBridge) : null
		const auth = hasBridge(AuthBridge) ? readBridge(AuthBridge) : null
		const userId = auth?.user?.id ?? null
		const initialTaskId = props.existingDraft?.task_id ?? props.taskId ?? null
		const initialContent = initialContentOf(props)
		const initialTask = initialTaskId ? sync?.tasksCollection.state.get(initialTaskId) : undefined
		const initialValues = initialFormValues(settings, props, initialContent, initialTask?.name)
		const storedPermissionsMode = readStoredJson<PermissionsMode>(DRAFT_LAUNCHER_PERMISSIONS_MODE_KEY, 'default')

		// Update task default working directory checkbox state
		// Auto-toggle ON for non-owner first session when local default differs from task default
		const updateTaskDir = (() => {
			if (props.initialUpdateTaskDir !== undefined) {
				return props.initialUpdateTaskDir
			}
			if (!initialTask || !userId) {
				return false
			}
			if (initialTask.resource_owner_user_id === userId) {
				return false
			}
			const userSettingRows = sync === null ? [] : Array.from(sync.taskUserSettingsCollection.state.values())
			const hasUserSettings = userSettingRows.some(
				(row) => row.task_id === initialTask.id && row.user_id === userId,
			)
			if (hasUserSettings) {
				return false
			}
			return settings.defaultDirectory !== initialTask.default_working_directory
		})()

		// Determine effective permissions mode: existing draft takes precedence, then route/local preferences.
		// For new drafts, the selected model can promote or repair the initial permission mode.
		const basePermissionsMode: PermissionsMode = props.existingDraft?.permissions_mode
			? // SAFETY: the draft row stores one of the permission modes.
				(props.existingDraft.permissions_mode as PermissionsMode)
			: (props.initialPermissionsMode ?? storedPermissionsMode)
		const permissionsMode: PermissionsMode = props.existingDraft
			? basePermissionsMode
			: resolvePermissionsModeForSelectedModel({
					model: initialValues.model,
					currentPermissionsMode: basePermissionsMode,
				}).nextPermissionsMode

		const keyHandle: FileMentionKeyHandle = { current: null }
		const begun = $.set({
			form: initialValues,
			defaultForm: initialValues,
			content: initialContent,
			selectedTaskId: initialTaskId,
			updateTaskDir,
			isWorkingDirValid: false,
			permissionsMode,
			bypassDialogOpen: false,
			modelSelectorOpen: false,
			effortSelectorOpen: false,
			fastModePendingEnable: false,
			isLaunching: false,
			launchingRef: { current: false },
			repositoryDirectoryDialogOpen: false,
			repositoryDirectorySelection: null,
			repositorySourceDialogOpen: false,
			pendingSourceLaunch: null,
			pendingSourceRequest: null,
			saveDraftDialogOpen: false,
			saveDraftDecision: null,
			launchModalOpen: false,
			launchDaemon: createInitialLaunchDaemonState(),
			isTargetHostOnline: true,
			verifiedClaudePath: null,
			editor: null,
			fileMentionSuggestion: undefined,
			fileMentionOpen: false,
			fileMentionPosition: initialFileMentionPosition,
			fileMentionQuery: '',
			fileMentionProps: null,
			fileMentionKeyHandle: keyHandle,
			pendingUploadCount: 0,
			reservedFileNames: new Map(),
			taskArtifacts: [],
			userId,
			organizationId: auth?.organizationId ?? null,
			dbOrganizationId: null,
			settings,
			fastModeAcknowledged: useSettingsStore.getState().fastModeWarningAcknowledged,
			lastUsedHostId: readStoredJson<string | null>(LAST_USED_HOST_KEY, null),
			storedPermissionsMode,
			homeDirectory: null,
			localHostId: readLocalHostIdState().localHostId,
			aliases: null,
			sortedTasks: [],
			specificTask: null,
			selectedTask: null,
			userSettings: null,
			onlineHosts: null,
			taskLastUsedHost: { hostId: null, isReady: false },
			workspaceSetup: null,
			projectWorkspace: null,
			recentDirectories: null,
			models: BUNDLED_MODEL_REGISTRY,
			setupHost: null,
			discoveryEnabled: useSettingsStore.getState().agentCommandDiscoveryEnabled,
			slashCommandRows: null,
			settledWorkspacePath: initialValues.workingDirectory.trim(),
		})
		// Validate a pre-populated working directory once on mount so the "update task default"
		// checkbox can decide whether to show (the checkbox independently re-checks that the directory
		// differs from the task default, so validating even when they match is harmless). Ongoing edits
		// are validated on blur.
		const validating =
			props.initialWorkingDirectory && initialTaskId
				? begun.run(ValidateInitialDirectory.make({ path: props.initialWorkingDirectory }))
				: begun
		return validating.run(WaitBeforeEditorFocus.make())
	},
	update: {
		ChangedAuth: ($, { userId, organizationId }) => $.evolve({ userId, organizationId }),
		ChangedUserInfo: ($, { dbOrganizationId }) => $.evolve({ dbOrganizationId }),
		ChangedSettings: ($, { settings }) => $.evolve({ settings }),
		ChangedFastModeAcknowledgement: ($, { acknowledged }) => $.evolve({ fastModeAcknowledged: acknowledged }),
		ChangedLastUsedHostId: ($, { hostId }) => $.evolve({ lastUsedHostId: hostId }),
		ChangedStoredPermissionsMode: ($, { mode }) => $.evolve({ storedPermissionsMode: mode }),
		ChangedHomeDirectory: ($, { directory }) => $.evolve({ homeDirectory: directory }),
		ChangedLocalHostId: ($, { localHostId }) => $.evolve({ localHostId }),
		ChangedHostAliases: ($, { aliases }) => $.evolve({ aliases }),
		ChangedEditableTasks: ($, { tasks }) => $.evolve({ sortedTasks: tasks }),
		ChangedSpecificTask: ($, { read }) => $.evolve({ specificTask: read }),
		ChangedSelectedTask: ($, { read }) => $.evolve({ selectedTask: read }),
		ChangedUserSettings: ($, { read }) => $.evolve({ userSettings: read }),
		ChangedOnlineHosts: ($, { read }) => $.evolve({ onlineHosts: read }),
		ChangedTaskLastUsedHost: ($, { lastUsed }) => $.evolve({ taskLastUsedHost: lastUsed }),
		ChangedWorkspaceSetup: ($, { read }) => $.evolve({ workspaceSetup: read }),
		ChangedProjectWorkspace: ($, { state }) => $.evolve({ projectWorkspace: state }),
		ChangedRecentDirectories: ($, { read }) => $.evolve({ recentDirectories: read }),
		ChangedModelRegistry: ($, { models }) => $.evolve({ models }),
		ChangedSetupHost: ($, { host }) => $.evolve({ setupHost: host }),
		ChangedDiscoveryEnabled: ($, { enabled }) => $.evolve({ discoveryEnabled: enabled }),
		ChangedSlashCommandRows: ($, { read }) => $.evolve({ slashCommandRows: read }),
		// The debounced path is taken only while it still equals the current one.
		SettledWorkspacePath: ($, { path }) =>
			path === $.model.form.workingDirectory.trim() ? $.evolve({ settledWorkspacePath: path }) : $.model,
		ChangedTaskArtifacts: ($, { artifacts }) => $.evolve({ taskArtifacts: artifacts }),

		UpdatedTitle: ($, { title }) => $.evolve({ form: { ...$.model.form, title } }),
		UpdatedWorkingDirectory: ($, { value }) => $.evolve({ form: { ...$.model.form, workingDirectory: value } }),
		BlurredWorkingDirectory: ($, { path }) => {
			// Only validate filesystem paths for colocated (local) hosts
			if (!derive($.model).isColocated) {
				return $.evolve({ isWorkingDirValid: true })
			}
			if (path && path.trim() !== '') {
				return $.run(ValidateWorkingDirectory.make({ path }))
			}
			return $.evolve({ isWorkingDirValid: false })
		},
		// Sync TipTap content to form field
		ChangedContent: ($, { content }) =>
			$.evolve({ content, form: { ...$.model.form, text: getTextFromContent(content) } }),
		PickedFormModel: ($, { model: picked }) => {
			const { model } = $
			const derived = derive(model)
			const form = withConfiguredDefaults(
				model.settings,
				{ ...model.form, model: picked },
				model.form.codingAgent,
				model.form.provider,
				picked,
				model.models,
			)
			const permissions = permissionsChangeFor(model, derived, form.provider, picked)
			const next = $.evolve({ form })
			if (permissions === null) {
				return next
			}
			return next
				.evolve({ permissionsMode: permissions, storedPermissionsMode: permissions })
				.run(StoreValue.make({ key: DRAFT_LAUNCHER_PERMISSIONS_MODE_KEY, value: permissions }))
		},
		PickedAgentOption: ($, { option }) => {
			if (option.agent === 'claude') {
				return applyPatch($, agentChangePatch($.model, 'claude'))
			}
			return $.run(
				GuardCodingAgentSetup.make({
					agent: option.agent,
					provider: option.provider,
					host: $.model.setupHost,
					then: AfterSetupGuard.ChangeAgent({ agent: option.agent, provider: option.provider }),
				}),
			)
		},
		ContinuedAfterSetupGuard: ($, { then }) =>
			AfterSetupGuard.$match(then, {
				ChangeAgent: ({ agent, provider }) => {
					const { model } = $
					const derived = derive(model)
					const defaultModel = getDefaultModel(model.settings, agent, provider)
					const form = withLaunchConfiguration(
						model.settings,
						{ ...model.form, codingAgent: agent },
						agent,
						provider,
						defaultModel,
						model.models,
					)
					const permissions = permissionsChangeFor(model, derived, form.provider, defaultModel)
					const next = $.evolve({ form })
					if (permissions === null) {
						return next
					}
					return next
						.evolve({ permissionsMode: permissions, storedPermissionsMode: permissions })
						.run(StoreValue.make({ key: DRAFT_LAUNCHER_PERMISSIONS_MODE_KEY, value: permissions }))
				},
				ChangeHost: ({ hostId }) => applyPatch($, hostChangePatch($.model, derive($.model), hostId)),
			}),
		RequestedOpenModelSelector: ($) => $.evolve({ modelSelectorOpen: true }),
		RequestedCloseModelSelector: ($) => $.evolve({ modelSelectorOpen: false }),
		PickedEffort: ($, { effort }) => $.evolve({ form: { ...$.model.form, effort } }),
		RequestedOpenEffortSelector: ($) => $.evolve({ effortSelectorOpen: true }),
		RequestedCloseEffortSelector: ($) => $.evolve({ effortSelectorOpen: false }),
		ToggledFastMode: ($, { next }) => {
			if (decideFastModeToggle($.model.fastModeAcknowledged, next) === 'warn') {
				return $.evolve({ fastModePendingEnable: true })
			}
			return $.evolve({ form: { ...$.model.form, fastMode: next } })
		},
		ToggledBypass: toggleBypass,
		PickedPermissionMode: ($, { mode }) => changePermissionMode($, mode),
		RequestedSubmit: ($) => submit($),
		// The shortcuts submit only when the submit button would be enabled.
		PressedSubmitHotkey: ($) => {
			if (derive($.model).submitDisabled || $.model.isLaunching) {
				return $.model
			}
			return submit($)
		},
		RequestedDiscard: discardAndExit,
		ToggledUpdateTaskDir: ($, { checked }) => $.evolve({ updateTaskDir: checked }),
		CreatedEditor: ($, { editor }) => $.evolve({ editor }),
		PickedHost: ($, { hostId }) => {
			const { model } = $
			const derived = derive(model)
			const nextHost = derived.hostRows?.find((host) => host.host_id === hostId)
			const agent = model.form.codingAgent
			if (!nextHost || (agent !== 'codelayer' && agent !== 'fold')) {
				return applyPatch($, hostChangePatch(model, derived, hostId))
			}
			return $.run(
				GuardCodingAgentSetup.make({
					agent,
					provider: model.form.provider,
					host: {
						id: hostId,
						name:
							model.aliases?.find((alias) => alias.hostId === hostId)?.displayName ??
							nextHost.host_name ??
							hostId.substring(0, 6),
						isColocated: hostId === model.localHostId,
					},
					then: AfterSetupGuard.ChangeHost({ hostId }),
				}),
			)
		},
		ChangedTask: ($, { taskId }) => applyPatch($, taskChangePatch($.model, $.props, derive($.model), taskId)),

		UploadedFiles: ($, { files }) => uploadFiles($, files),
		DroppedViewportFiles: ($, { files }) => uploadFiles($, files),
		CompletedUploadFile: ($, { outcome }) =>
			UploadOutcome.$match(outcome, {
				Skipped: () => $.model,
				TooLarge: () => $.model,
				Uploaded: () => $.evolve({ pendingUploadCount: (count) => count - 1 }),
				AwaitingInsertion: () => $.evolve({ pendingUploadCount: (count) => count - 1 }),
				Failed: () => $.evolve({ pendingUploadCount: (count) => count - 1 }),
			}),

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

		PressedEscape: ($) => $.run(HandleEscape.make()),
		PressedToggleBypass: toggleBypass,
		PressedToggleAutoAccept: ($) =>
			// Keep alt+a hotkey toggling accept_edits <-> default
			changePermissionMode($, $.model.permissionsMode === 'accept_edits' ? 'default' : 'accept_edits'),
		PressedToggleModelSelector: ($) => $.evolve({ modelSelectorOpen: (open) => !open }),
		PressedFocusEditor: ($) => $.evolve({ editorCommand: editorCommandOf($.model, 'focus') }),

		StartedLaunch: ($) => $.evolve({ isLaunching: true }),
		FailedLaunch: ($) => $.evolve({ isLaunching: false }),
		ResetForm: ($) => $.evolve({ form: $.model.defaultForm }),
		NeedsRepositorySources: ($, { pending, request }) =>
			$.evolve({ pendingSourceLaunch: pending, pendingSourceRequest: request, isLaunching: false }),
		CompletedValidateInitialDirectory: ($, { valid }) => $.evolve({ isWorkingDirValid: valid }),
		CompletedValidateWorkingDirectory: ($, { valid }) => $.evolve({ isWorkingDirValid: valid }),
		CompletedWaitBeforeEditorFocus: ($) =>
			$.evolve({
				editorCommand: editorCommandOf(
					$.model,
					$.props.initialSlashCommand || $.props.initialPrompt ? 'focusEnd' : 'focus',
				),
			}),

		ClickedLocateRepositories: ($) => $.evolve({ repositoryDirectoryDialogOpen: true }),
		ClickedSetUpRepositories: ($) => $.evolve({ repositorySourceDialogOpen: true }),
		ContinuedRepositoryDirectory: ($, { directory }) => {
			const { selectedTaskId } = $.model
			const hostId = derive($.model).hostId
			return $.evolve({
				repositoryDirectorySelection: selectedTaskId
					? { taskId: selectedTaskId, hostId, directory }
					: $.model.repositoryDirectorySelection,
				repositoryDirectoryDialogOpen: false,
			})
		},
		CancelledRepositoryDirectory: ($) => $.evolve({ repositoryDirectoryDialogOpen: false }),
		CancelledRepositorySources: ($) =>
			$.model.pendingSourceLaunch !== null
				? $.evolve({ pendingSourceLaunch: null, pendingSourceRequest: null })
				: $.evolve({ repositorySourceDialogOpen: false }),
		SavedRepositorySources: ($) => {
			const { pendingSourceRequest } = $.model
			// The sources the launch waited for are saved: clear it, then guard the same launch again.
			if (pendingSourceRequest !== null) {
				return $.evolve({ pendingSourceLaunch: null, pendingSourceRequest: null }).run(
					LaunchSession.make({ request: pendingSourceRequest }),
				)
			}
			return $.evolve({ repositorySourceDialogOpen: false })
		},
		ConfirmedBypass: ($) =>
			$.evolve({ permissionsMode: 'bypass', storedPermissionsMode: 'bypass' }).run(
				StoreValue.make({ key: DRAFT_LAUNCHER_PERMISSIONS_MODE_KEY, value: 'bypass' }),
			),
		RequestedCloseBypassDialog: ($) => $.evolve({ bypassDialogOpen: false }),
		RequestedOpenChangeFastModeDialog: ($, { open }) => $.evolve({ fastModePendingEnable: open }),
		ConfirmedFastMode: ($, { dontAskAgain }) =>
			$.evolve({ form: { ...$.model.form, fastMode: true }, fastModePendingEnable: false }).run(
				ConfirmFastModeToggle.make({ dontAskAgain }),
			),

		RequestedNavigationDecision: ($, { decide }) => {
			// Launching a draft navigates to the new session — never block that navigation.
			if ($.model.isLaunching) {
				return $.run(AllowNavigation.make({ decide, blocked: false }))
			}
			const saveAction = shouldPromptSave($.model, $.props)
			if (saveAction === 'none') {
				return $.run(AllowNavigation.make({ decide, blocked: false }))
			}
			if (saveAction === 'auto-save') {
				return $.run(
					SaveDraft.make({
						request: draftSaveRequestOf($.model, $.props, derive($.model)),
						navigateBack: false,
						decide,
					}),
				)
			}
			// Open the save dialog and resolve once the user makes a choice.
			return $.evolve({ saveDraftDecision: { decide }, saveDraftDialogOpen: true })
		},
		RequestedSaveDraftFromDialog: ($) => {
			// When the dialog is gating a blocked navigation, the blocker performs the
			// navigation once we resolve, so skip the in-handler history.back(). When it
			// was opened directly (e.g. the escape hotkey), navigate back ourselves.
			const decision = $.model.saveDraftDecision
			return $.evolve({ saveDraftDecision: null }).run(
				SaveDraft.make({
					request: draftSaveRequestOf($.model, $.props, derive($.model)),
					navigateBack: decision === null,
					decide: decision?.decide ?? null,
				}),
			)
		},
		RequestedDiscardDraftFromDialog: ($) => {
			const decision = $.model.saveDraftDecision
			if (decision) {
				return $.evolve({ saveDraftDecision: null }).run(
					AllowNavigation.make({ decide: decision.decide, blocked: false }),
				)
			}
			return $.run(GoBack.make())
		},
		RequestedCloseSaveDraftDialog: ($) => {
			// Dialog dismissed without an explicit Save/Discard (cancel, escape):
			// keep the user on the page when this was gating a blocked navigation.
			const decision = $.model.saveDraftDecision
			const closed = $.evolve({ saveDraftDialogOpen: false, saveDraftDecision: null })
			return decision ? closed.run(AllowNavigation.make({ decide: decision.decide, blocked: true })) : closed
		},

		ClickedLaunchDaemonEntryPoint: ($) => $.evolve({ launchModalOpen: true }),
		ChangedLaunchModalOpen: ($, { open }) =>
			open
				? $.evolve({ launchModalOpen: true })
				: applyPatch($, { launchModalOpen: false, ...launchDaemonPatch(createInitialLaunchDaemonState()) }),
		RequestedResetLaunchDaemon: ($) => applyPatch($, launchDaemonPatch(createInitialLaunchDaemonState())),
		RequestedLaunchDaemon: ($) => {
			const { model } = $
			const view = derive(model).launchDaemonState
			const canLaunch = canLaunchDaemon({
				userId: model.userId,
				organizationId: model.organizationId,
				localDaemonEnabled: model.settings.localDaemonEnabled,
				isRunning: isLaunchDaemonRunning(view),
			})
			if (!canLaunch) {
				return $.model
			}
			return applyPatch($, launchDaemonPatch(beginLaunch(model.launchDaemon))).run(
				LaunchLocalDaemon.make({
					options: {
						syncMode: model.settings.syncForceMode,
						tokenFactory: (hostId) => readApi().client.auth.daemon.token.create({ hostId }),
						userId: model.userId,
						organizationId: model.organizationId,
					},
					verifiedClaudePath: model.verifiedClaudePath,
				}),
			)
		},
		AppliedLaunchDaemonEvent: ($, { event }) =>
			applyPatch($, launchDaemonPatch(applyLaunchEvent($.model.launchDaemon, event))),
		ChangedVerifiedClaudePath: ($, { path }) => $.evolve({ verifiedClaudePath: path }),
		ChangedTargetHostOnline: ($, { isOnline }) => $.evolve({ isTargetHostOnline: isOnline }),
		ExpiredHostWait: ($) => $.evolve({ launchDaemon: expireHostWait }),
	},
	subscriptions: ({ model, props }) => {
		const derived = derive(model)
		const { hostId, availableCodingAgent } = derived
		const { settings } = model
		const scopes = [HOTKEY_SCOPES.DRAFT_LAUNCHER]
		const initialTaskId = props.existingDraft?.task_id ?? props.taskId ?? null
		const fileMentionKeyHandle = model.fileMentionKeyHandle
		const alreadyReported =
			model.slashCommandRows?.data?.some((row) => row.workspace_path === model.settledWorkspacePath) ?? false
		return [
			Subscription.make(
				'auth',
				bridgeStream(AuthBridge).pipe(
					Stream.map((auth) => ({
						userId: auth.user?.id ?? null,
						organizationId: auth.organizationId ?? null,
					})),
					Stream.changesWith(
						(left, right) => left.userId === right.userId && left.organizationId === right.organizationId,
					),
					Stream.map((auth) => DraftLauncherMessage.ChangedAuth(auth)),
				),
			),
			Subscription.make(
				'user-info',
				userInfoStream().pipe(
					Stream.map((info) => info.dbOrganizationId ?? null),
					Stream.changes,
					Stream.map((dbOrganizationId) => DraftLauncherMessage.ChangedUserInfo({ dbOrganizationId })),
				),
			),
			Subscription.make(
				'settings',
				settingsStream().pipe(Stream.map((next) => DraftLauncherMessage.ChangedSettings({ settings: next }))),
			),
			Subscription.make(
				'fast-mode-acknowledgement',
				fastModeWarningAcknowledgedStream().pipe(
					Stream.map((acknowledged) => DraftLauncherMessage.ChangedFastModeAcknowledgement({ acknowledged })),
				),
			),
			Subscription.make(
				'last-used-host-id',
				localStorageStream<string | null>(LAST_USED_HOST_KEY, null).pipe(
					Stream.map((id) => DraftLauncherMessage.ChangedLastUsedHostId({ hostId: id })),
				),
			),
			Subscription.make(
				'stored-permissions-mode',
				localStorageStream<PermissionsMode>(DRAFT_LAUNCHER_PERMISSIONS_MODE_KEY, 'default').pipe(
					Stream.map((mode) => DraftLauncherMessage.ChangedStoredPermissionsMode({ mode })),
				),
			),
			Subscription.make(
				'home-directory',
				homeDirectoryStream().pipe(
					Stream.map((directory) => DraftLauncherMessage.ChangedHomeDirectory({ directory })),
				),
			),
			Subscription.make(
				'local-host-id',
				localHostIdStateStream().pipe(
					Stream.map((state) => state.localHostId),
					Stream.changes,
					Stream.map((localHostId) => DraftLauncherMessage.ChangedLocalHostId({ localHostId })),
				),
			),
			Subscription.make(
				'host-aliases',
				hostAliasesStream().pipe(
					Stream.map((result) => DraftLauncherMessage.ChangedHostAliases({ aliases: result.data ?? null })),
				),
			),
			// Query tasks for the selector - shows all tasks with edit access (owned or ACL edit)
			Subscription.make('editable-tasks', [model.userId], ([userId]) =>
				editableTasksStream({ limit: 50, userId }).pipe(
					Stream.map(({ tasks }) => DraftLauncherMessage.ChangedEditableTasks({ tasks })),
				),
			),
			// The specific task, when it comes from the URL or a draft but is not in the recent list.
			Subscription.make('specific-task', [initialTaskId], ([taskId]) =>
				taskRowsStream(taskId).pipe(Stream.map((read) => DraftLauncherMessage.ChangedSpecificTask({ read }))),
			),
			// The full selected task: its slug is needed for the file upload path.
			Subscription.make('selected-task', [model.selectedTaskId], ([taskId]) =>
				taskRowsStream(taskId).pipe(Stream.map((read) => DraftLauncherMessage.ChangedSelectedTask({ read }))),
			),
			Subscription.make('user-settings', [model.userId], ([userId]) =>
				userSettingsStream(userId).pipe(
					Stream.map((read) => DraftLauncherMessage.ChangedUserSettings({ read })),
				),
			),
			Subscription.make('online-hosts', [model.userId], ([userId]) =>
				onlineHostsStream(userId).pipe(Stream.map((read) => DraftLauncherMessage.ChangedOnlineHosts({ read }))),
			),
			Subscription.make('task-last-used-host', [model.selectedTaskId, model.userId], ([taskId, userId]) =>
				taskLastUsedHostStream(taskId, userId).pipe(
					Stream.map((lastUsed) => DraftLauncherMessage.ChangedTaskLastUsedHost({ lastUsed })),
				),
			),
			Subscription.make('workspace-setup', [model.selectedTaskId], ([taskId]) =>
				workspaceSetupStream(taskId).pipe(
					Stream.map((read) => DraftLauncherMessage.ChangedWorkspaceSetup({ read })),
				),
			),
			Subscription.make(
				'project-workspace',
				[model.selectedTaskId, derived.selectedTaskWorkspaceId, hostId],
				([taskId, workspaceId, selectedHostId]) =>
					projectWorkspaceLaunchStream({ taskId, workspaceId, hostId: selectedHostId }).pipe(
						Stream.map((state) => DraftLauncherMessage.ChangedProjectWorkspace({ state })),
					),
			),
			Subscription.make('model-registry', [hostId], ([selectedHostId]) =>
				hostModelRegistryStream(selectedHostId).pipe(
					Stream.map((models) => DraftLauncherMessage.ChangedModelRegistry({ models })),
				),
			),
			Subscription.make('setup-host', [hostId], ([selectedHostId]) =>
				codingAgentSetupHostStream(selectedHostId).pipe(
					Stream.map((host) => DraftLauncherMessage.ChangedSetupHost({ host })),
				),
			),
			// Get recent directories for the selected host
			Subscription.make('recent-directories', [hostId, model.userId], ([selectedHostId, userId]) =>
				recentDirectoriesStream(selectedHostId, userId).pipe(
					Stream.map((read) => DraftLauncherMessage.ChangedRecentDirectories({ read })),
				),
			),
			Subscription.make(
				'agent-command-discovery',
				agentCommandDiscoveryEnabledStream().pipe(
					Stream.map((enabled) => DraftLauncherMessage.ChangedDiscoveryEnabled({ enabled })),
				),
			),
			Subscription.make(
				'slash-command-rows',
				[hostId, availableCodingAgent, model.discoveryEnabled],
				([selectedHostId, agent, discoveryEnabled]) =>
					agentSlashCommandRowsStream({ hostId: selectedHostId, agent, discoveryEnabled }).pipe(
						Stream.map((read) => DraftLauncherMessage.ChangedSlashCommandRows({ read })),
					),
			),
			// `useDebounce(workingDirectory.trim(), 500)`: a change restarts the wait.
			Subscription.make('settle-workspace-path', [model.form.workingDirectory.trim()], ([path]) =>
				Stream.fromEffect(
					settleWorkspacePath(path).pipe(
						Effect.map((settled) => DraftLauncherMessage.SettledWorkspacePath({ path: settled })),
					),
				),
			),
			Subscription.make(
				'discover-workspace-agent-commands',
				[
					hostId,
					availableCodingAgent,
					model.settledWorkspacePath,
					model.discoveryEnabled && (model.slashCommandRows?.isReady ?? false),
					alreadyReported,
				],
				([selectedHostId, agent, settledWorkspacePath, enabled, reported]) =>
					discoverWorkspaceAgentCommandsStream({
						hostId: selectedHostId,
						agent,
						settledWorkspacePath,
						enabled,
						alreadyReported: reported,
					}),
			),
			Subscription.make('task-artifacts', [model.selectedTaskId ?? ''], ([taskId]) =>
				taskArtifactsStream(taskId).pipe(
					Stream.map((artifacts) => DraftLauncherMessage.ChangedTaskArtifacts({ artifacts })),
				),
			),
			Subscription.make('file-mention-suggestion', [derived.hasHosts], ([enabled]) =>
				fileMentionSuggestionStream(enabled, fileMentionKeyHandle),
			),
			Subscription.make(
				'verified-claude-path',
				verifiedClaudePathStream().pipe(
					Stream.map((path) => DraftLauncherMessage.ChangedVerifiedClaudePath({ path })),
				),
			),
			Subscription.make(
				'target-host-online',
				[model.launchDaemon.targetHostId, model.dbOrganizationId, model.userId],
				([targetHostId, dbOrganizationId, userId]) =>
					isHostOnlineStream(
						hostOnlineIdentity({
							targetHostId,
							dbOrganizationId: dbOrganizationId ?? undefined,
							userId,
						}),
					).pipe(
						Stream.map((online) =>
							DraftLauncherMessage.ChangedTargetHostOnline({ isOnline: online.isOnline }),
						),
					),
			),
			model.launchDaemon.status === 'waiting-for-host' &&
				Subscription.make('host-wait', [model.launchDaemon.targetHostId], () =>
					hostWaitExpiryStream().pipe(Stream.map(() => DraftLauncherMessage.ExpiredHostWait())),
				),
			// The draft navigation blocker. Launching is never blocked.
			!model.isLaunching && Subscription.make('navigation-blocker', navigationDecisionStream(model.launchingRef)),

			// ============ HOTKEY SCOPES ============
			Subscription.make(
				'scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.DRAFT_LAUNCHER,
					rootScopeDisabled: false,
					componentName: 'DraftLauncher',
				}),
			),
			model.bypassDialogOpen &&
				Subscription.make(
					'bypass-scope',
					hotkeyScopeStream({
						scope: HOTKEY_SCOPES.BYPASS_PERMISSIONS_DIALOG,
						rootScopeDisabled: true,
						componentName: 'BypassPermissionsDialog',
					}),
				),
			model.saveDraftDialogOpen &&
				Subscription.make(
					'save-draft-scope',
					hotkeyScopeStream({
						scope: HOTKEY_SCOPES.SAVE_DRAFT_DIALOG,
						rootScopeDisabled: true,
						componentName: 'SaveDraftDialog',
					}),
				),

			// ============ HOTKEYS ============

			// cmd+enter / ctrl+enter - Launch session
			// enableOnContentEditable is false because TipTap's Mod-Enter extension handles
			// submit when the editor is focused. Having both causes duplicate session launches.
			Subscription.make(
				'hotkey:submit',
				hotkeyStream('mod+enter', {
					enableOnFormTags: true,
					enableOnContentEditable: false,
					scopes,
					preventDefault: true,
				}).pipe(Stream.map(() => DraftLauncherMessage.PressedSubmitHotkey())),
			),
			settings.sendMessageKeybinding === 'enter' &&
				Subscription.make('hotkey:form-field-submit', [HOTKEY_SCOPES.DRAFT_LAUNCHER], ([scope]) =>
					formFieldSubmitHotkeyStream(scope).pipe(
						Stream.map(() => DraftLauncherMessage.PressedSubmitHotkey()),
					),
				),
			// e - Exit/discard
			Subscription.make(
				'hotkey:discard',
				hotkeyStream('e', {
					enableOnFormTags: false, // Don't trigger when typing in inputs
					scopes,
					preventDefault: true,
				}).pipe(Stream.map(() => DraftLauncherMessage.RequestedDiscard())),
			),
			// esc - Blur focused element, or check if should save before navigating back
			!model.saveDraftDialogOpen &&
				!model.repositoryDirectoryDialogOpen &&
				Subscription.make(
					'hotkey:escape',
					hotkeyStream('escape', {
						enableOnFormTags: true,
						enableOnContentEditable: true,
						scopes,
						preventDefault: true,
					}).pipe(Stream.map(() => DraftLauncherMessage.PressedEscape())),
				),
			// opt+y / alt+y - Toggle bypass permissions
			Subscription.make(
				'hotkey:bypass',
				hotkeyStream('alt+y', {
					enableOnFormTags: true,
					enableOnContentEditable: true,
					scopes,
					preventDefault: true,
				}).pipe(Stream.map(() => DraftLauncherMessage.PressedToggleBypass())),
			),
			// opt+a / alt+a - Toggle auto-accept edits
			Subscription.make(
				'hotkey:auto-accept',
				hotkeyStream('alt+a', {
					enableOnFormTags: true,
					enableOnContentEditable: true,
					scopes,
					preventDefault: true,
				}).pipe(Stream.map(() => DraftLauncherMessage.PressedToggleAutoAccept())),
			),
			// shift+m - Toggle model selector dropdown
			Subscription.make(
				'hotkey:model-selector',
				hotkeyStream('shift+m', {
					enableOnFormTags: false,
					enableOnContentEditable: false,
					scopes,
					preventDefault: true,
				}).pipe(Stream.map(() => DraftLauncherMessage.PressedToggleModelSelector())),
			),
			// enter - Focus the text input if not already focused
			Subscription.make(
				'hotkey:focus-editor',
				hotkeyStream('enter', {
					enableOnFormTags: false, // Don't trigger when already in a form element
					scopes,
					preventDefault: true,
				}).pipe(Stream.map(() => DraftLauncherMessage.PressedFocusEditor())),
			),
		]
	},
	view: (h, model) => {
		const derived = derive(model)
		const { form, settings } = model
		const {
			hostId,
			hasHosts,
			hostRows,
			availableCodingAgent,
			displayedWorkingDirectory,
			isColocated,
			selectedTaskSlug,
		} = derived
		const canUpload = Boolean(model.selectedTaskId && selectedTaskSlug)
		const launcherSlashCommands = resolveAgentSlashCommands({
			rows: model.slashCommandRows?.data,
			discoveryEnabled: model.discoveryEnabled,
			hostId,
			agent: availableCodingAgent,
			workspacePath: derived.currentWorkingDirectory,
			fallbackCommands: LAUNCHER_FALLBACK_SLASH_COMMANDS,
			omitStartOfMessageOnly: true,
		})
		const useFilesystemDir = isDesktop() && isColocated
		const directoryInputKind = getDirectoryInputKind(
			derived.usesPlannedDirectory,
			derived.workspaceLaunchChoices.length > 0,
			useFilesystemDir,
		)
		const recentDirectories = recentDirectoriesOf(model.recentDirectories?.data)
		const placeholder = 'Select a directory to work in...'
		const directoryInput = (() => {
			switch (directoryInputKind) {
				case 'planned':
					return Input(h, { class: 'mt-1 font-mono' }).value(displayedWorkingDirectory).disabled(true)
				case 'workspace':
					return WorkspaceDirectorySelector(h, {
						props: {
							value: displayedWorkingDirectory,
							choices: derived.workspaceLaunchChoices,
							enableFilesystemBrowsing: useFilesystemDir,
							placeholder,
							class: 'mt-1',
							disabled: model.isLaunching || derived.requiresRepositoryLocations,
							pendingWorkspaceSetup: derived.requiresRepositoryLocations,
						},
						onEmit: {
							RequestedPath: ({ path }) => DraftLauncherMessage.UpdatedWorkingDirectory({ value: path }),
							CommittedPath: ({ path }) => DraftLauncherMessage.BlurredWorkingDirectory({ path }),
						},
					})
				case 'filesystem':
					return DirectorySearchInputWithFilesystem(h, {
						props: {
							value: displayedWorkingDirectory,
							placeholder,
							recentDirectories,
							class: 'mt-1',
							disabled: model.isLaunching,
						},
						onEmit: {
							RequestedValue: ({ value }) => DraftLauncherMessage.UpdatedWorkingDirectory({ value }),
							Confirmed: () => undefined,
							Validated: ({ path }) => DraftLauncherMessage.BlurredWorkingDirectory({ path }),
						},
					})
				case 'remote':
					// Plain directory input for remote hosts (no filesystem browsing)
					return h.div.children(
						Input(h, { class: 'font-mono' })
							.attr('placeholder', placeholder)
							.value(displayedWorkingDirectory)
							.on('input', ({ value }) => DraftLauncherMessage.UpdatedWorkingDirectory({ value })),
						isDesktop() && !isColocated
							? h.p
									.class('text-xs text-muted-foreground mt-1')
									.children('This is a remote host. Directory auto-complete is not available.')
							: null,
					)
			}
		})()

		const position = model.fileMentionPosition
		const mentionStyle = {
			top: position.direction === 'up' ? 'auto' : `${position.top}px`,
			bottom: position.direction === 'up' ? `${window.innerHeight - position.top}px` : 'auto',
			left: position.horizontal === 'left' ? `${position.left}px` : 'auto',
			right: position.horizontal === 'right' ? `${position.right}px` : 'auto',
			maxWidth: `${position.maxWidth}px`,
		}

		return h.div
			.class('w-full  min-h-0 flex-grow overflow-y-auto')
			.onMount(
				ViewportFileDrop({ enabled: canUpload }).pipe(
					Mount.map((files) => DraftLauncherMessage.DroppedViewportFiles({ files })),
				),
			)
			.children(
				h.div.class('container px-auto py-8 px-4 mx-auto').children(
					// Host Selection Dropdown — value is the derived effective host
					Select(h, {
						key: 'host',
						props: {
							items: (hostRows ?? [])
								.filter((host) => host.host_id)
								.map((host) => ({
									value: host.host_id,
									label: formatHostName(model.aliases ?? undefined, host),
								})),
							value:
								hostRows?.some((host) => host.host_id === hostId) === true && hostId !== ''
									? hostId
									: undefined,
							disabled: !hasHosts || model.isLaunching,
							placeholder: hasHosts ? 'Select a host...' : 'No hosts online',
						},
						onEmit: {
							RequestedOpen: () => undefined,
							RequestedClose: () => undefined,
							Picked: ({ value }) => DraftLauncherMessage.PickedHost({ hostId: value }),
						},
						view: (select) =>
							Field(h, { class: 'px-2 mb-4' }).children(
								FieldLabel(h, {
									class: 'text-xs uppercase tracking-wider text-muted-foreground',
								}).children(
									Icon(h, 'Monitor', Monitor, { class: 'h-3 w-3 inline-block mr-1' }),
									' host',
								),
								SelectContent(h, select, {
									children: (hostRows ?? [])
										.filter((host) => host.host_id)
										.map((host) =>
											SelectItem(h, select, {
												value: host.host_id,
												children: [formatHostName(model.aliases ?? undefined, host)],
											}),
										),
								}),
								SelectTrigger(h, select, { class: 'mt-1 w-full', children: [SelectValue(h, select)] }),
								!hasHosts && derived.hostsReady
									? FieldDescription(h, { class: 'flex items-center gap-2' }).children(
											h.span.children(
												'No hosts are currently online. Start a daemon to launch sessions.',
											),
											settings.localDaemonEnabled
												? LaunchDaemonEntryPoint(h).on('click', () =>
														DraftLauncherMessage.ClickedLaunchDaemonEntryPoint(),
													)
												: null,
										)
									: null,
							),
					}),

					// Task Selection
					Field(h, { class: 'px-2 mb-4' }).children(
						FieldLabel(h, { class: 'text-xs uppercase tracking-wider text-muted-foreground' }).children(
							Icon(h, 'FolderKanban', FolderKanban, { class: 'h-3 w-3 inline-block mr-1' }),
							' Task (optional)',
						),
						TaskSelector(h, {
							props: {
								value: model.selectedTaskId,
								tasks: derived.taskOptions,
								placeholder: 'Select a task...',
								disabled: model.isLaunching,
								matchTriggerWidth: true,
							},
							onEmit: {
								RequestedChangeTask: ({ taskId }) => DraftLauncherMessage.ChangedTask({ taskId }),
							},
						}),
					),

					derived.showLegacySetupBanner
						? WorkspaceSetupRequirement(h, {
								key: 'legacy-setup',
								hostName: derived.setupHostName,
								...derived.legacySetupCopy,
								onLocate: () => DraftLauncherMessage.ClickedLocateRepositories(),
							})
						: null,
					derived.showProjectSetupBanner
						? WorkspaceSetupRequirement(h, {
								key: 'project-setup',
								hostName: derived.setupHostName,
								...derived.projectSetupCopy,
								onLocate: () => DraftLauncherMessage.ClickedSetUpRepositories(),
							})
						: null,

					DraftLauncherForm(h, {
						props: {
							title: form.title,
							workingDir: displayedWorkingDirectory,
							hideWorkingDirectory: derived.hideWorkingDirectory,
							workingDirectoryLabel: derived.usesPlannedDirectory
								? 'session working directory'
								: undefined,
							describesWorkingDirectory: derived.explainPlannedDirectory,
							customDirectoryInput: true,
							content: model.content,
							recentDirectories,
							agent: availableCodingAgent,
							provider: form.provider,
							agentOptions: derived.draftAgentOptions,
							agentChangeable: true,
							model: form.model,
							modelOptions: derived.models.optionsFor({
								agent: availableCodingAgent,
								provider: form.provider,
							}),
							effort: derived.selectedEffort,
							effortCapability: derived.effortCapability,
							effortChangeable: true,
							effortSelectorOpen: model.effortSelectorOpen,
							fastMode: derived.selectedFastMode,
							fastModeCapability: derived.fastModeCapability,
							fastModeChangeable: true,
							bypassEnabled: model.permissionsMode === 'bypass',
							permissionsMode: model.permissionsMode,
							codingAgent: availableCodingAgent,
							bypassTimeoutMinutes: null,
							submitShortcut: settings.sendMessageKeybinding,
							submitShortcutLabel: derived.sendMessageShortcutLabel,
							discardable: true,
							isSubmitting: model.isLaunching,
							submitDisabled: derived.submitDisabled,
							pendingUploadCount: model.pendingUploadCount,
							slashCommands: launcherSlashCommands,
							showSkillsHint: availableCodingAgent === 'claude',
							fileMentionSuggestion: model.fileMentionSuggestion,
							editorCommand: model.editorCommand,
							acceptsFilePaste: canUpload,
							fileDroppable: canUpload,
							modelSelectorOpen: model.modelSelectorOpen,
							showUpdateTaskDirCheckbox:
								!derived.requiresRepositoryLocations && derived.shouldShowUpdateTaskDirCheckbox,
							updateTaskDir: model.updateTaskDir,
							updateTaskDirCheckboxLabel: derived.updateTaskDirCheckboxLabel,
						},
						onEmit: {
							RequestedTitle: ({ title }) => DraftLauncherMessage.UpdatedTitle({ title }),
							RequestedWorkingDir: ({ dir }) =>
								DraftLauncherMessage.UpdatedWorkingDirectory({ value: dir }),
							RequestedContent: ({ content }) => DraftLauncherMessage.ChangedContent({ content }),
							PickedModel: ({ model: picked }) => DraftLauncherMessage.PickedFormModel({ model: picked }),
							PickedAgentOption: ({ option }) => DraftLauncherMessage.PickedAgentOption({ option }),
							RequestedOpenModelSelector: () => DraftLauncherMessage.RequestedOpenModelSelector(),
							RequestedCloseModelSelector: () => DraftLauncherMessage.RequestedCloseModelSelector(),
							PickedEffort: ({ effort }) => DraftLauncherMessage.PickedEffort({ effort }),
							RequestedOpenEffortSelector: () => DraftLauncherMessage.RequestedOpenEffortSelector(),
							RequestedCloseEffortSelector: () => DraftLauncherMessage.RequestedCloseEffortSelector(),
							ToggledFastMode: ({ next }) => DraftLauncherMessage.ToggledFastMode({ next }),
							ToggledBypass: () => DraftLauncherMessage.ToggledBypass(),
							PickedPermissionMode: ({ mode }) => DraftLauncherMessage.PickedPermissionMode({ mode }),
							RequestedSubmit: () => DraftLauncherMessage.RequestedSubmit(),
							RequestedDiscard: () => DraftLauncherMessage.RequestedDiscard(),
							PastedFiles: ({ files }) => DraftLauncherMessage.UploadedFiles({ files }),
							DroppedFiles: ({ files }) => DraftLauncherMessage.UploadedFiles({ files }),
							ToggledUpdateTaskDir: ({ checked }) =>
								DraftLauncherMessage.ToggledUpdateTaskDir({ checked }),
							CreatedEditor: ({ editor }) => DraftLauncherMessage.CreatedEditor({ editor }),
						},
						slots: {
							directoryInput,
							workingDirectoryDescription: derived.explainPlannedDirectory
								? h.text(PLANNED_DIRECTORY_DESCRIPTION)
								: undefined,
						},
					}),

					model.fileMentionOpen
						? // The mention list is drawn in place, in the top layer, where React portalled it to the body.
							h.div
								.popover('manual', true)
								.class(
									'ui-portal fixed z-50 bg-popover border rounded-md shadow-lg min-w-[300px] w-fit m-0 p-0 overflow-visible',
								)
								.style(mentionStyle)
								.children(
									FileMentionDropdown(h, {
										props: {
											query: model.fileMentionQuery,
											taskId: model.selectedTaskId,
											workingDirectory: derived.currentWorkingDirectory || null,
											isHostOffline: !hasHosts,
											isRemoteHost: isDesktop() && !isColocated,
											canContinueQuery: true,
											keyHandle: model.fileMentionKeyHandle,
										},
										onEmit: {
											Picked: ({ id, label, isDirectory, isArtifact }) =>
												DraftLauncherMessage.PickedFileMentionItem({
													item: { id, label, isDirectory, isArtifact },
												}),
											RequestedContinueQuery: ({ text }) =>
												DraftLauncherMessage.RequestedContinueFileMentionQuery({ text }),
										},
									}),
								)
						: null,
				),

				// Bypass Permissions Dialog with its own hotkey scope
				BypassPermissionsDialog(h, {
					props: { open: model.bypassDialogOpen, hotkeyScope: HOTKEY_SCOPES.BYPASS_PERMISSIONS_DIALOG },
					onEmit: {
						Confirmed: () => DraftLauncherMessage.ConfirmedBypass(),
						RequestedClose: () => DraftLauncherMessage.RequestedCloseBypassDialog(),
					},
				}),

				// Fast Mode Warning Dialog — owns its own hotkey scope boundary
				FastModeWarningDialog(h, {
					props: { open: model.fastModePendingEnable },
					onEmit: {
						RequestedOpenChange: ({ open }) =>
							DraftLauncherMessage.RequestedOpenChangeFastModeDialog({ open }),
						Confirmed: ({ dontAskAgain }) => DraftLauncherMessage.ConfirmedFastMode({ dontAskAgain }),
					},
				}),

				model.repositoryDirectoryDialogOpen && derived.selectedTaskFull?.workspace_spec
					? RepositoryDirectoryDialog(h, {
							key: `${derived.selectedTaskFull.id}:${hostId}`,
							props: {
								open: true,
								workspaceSpec: derived.selectedTaskFull.workspace_spec,
								hostId,
								hostName: derived.selectedHostName,
								isColocated,
								initialDirectory: derived.selectedRepositoryDirectory,
							},
							onEmit: {
								Continued: ({ repositoryDirectory }) =>
									DraftLauncherMessage.ContinuedRepositoryDirectory({
										directory: repositoryDirectory,
									}),
								Cancelled: () => DraftLauncherMessage.CancelledRepositoryDirectory(),
							},
						})
					: null,
				repositorySourceSetupDialog(h, {
					pending: model.pendingSourceLaunch,
					onCancelled: DraftLauncherMessage.CancelledRepositorySources(),
					onSaved: DraftLauncherMessage.SavedRepositorySources(),
				}),
				model.repositorySourceDialogOpen && model.selectedTaskId && derived.projectWorkspace
					? TaskRepositorySourceSetupDialogWired(h, {
							key: `${model.selectedTaskId}:${hostId}`,
							props: {
								taskId: model.selectedTaskId,
								repositories: derived.projectWorkspace.repositories,
								hostId,
								hostName: derived.selectedHostName,
								submitLabel: 'Save',
							},
							onEmit: {
								Cancelled: () => DraftLauncherMessage.CancelledRepositorySources(),
								Saved: () => DraftLauncherMessage.SavedRepositorySources(),
							},
						})
					: null,

				// Save Draft Dialog with its own hotkey scope
				SaveDraftDialog(h, {
					props: { open: model.saveDraftDialogOpen, hotkeyScope: HOTKEY_SCOPES.SAVE_DRAFT_DIALOG },
					onEmit: {
						RequestedSave: () => DraftLauncherMessage.RequestedSaveDraftFromDialog(),
						RequestedDiscard: () => DraftLauncherMessage.RequestedDiscardDraftFromDialog(),
						RequestedClose: () => DraftLauncherMessage.RequestedCloseSaveDraftDialog(),
					},
				}),

				LaunchDaemonModal(h, {
					props: {
						open: model.launchModalOpen,
						state: derived.launchDaemonState,
						canLaunch: canLaunchDaemon({
							userId: model.userId,
							organizationId: model.organizationId,
							localDaemonEnabled: settings.localDaemonEnabled,
							isRunning: isLaunchDaemonRunning(derived.launchDaemonState),
						}),
						isRunning: isLaunchDaemonRunning(derived.launchDaemonState),
					},
					onEmit: {
						ChangedOpen: ({ open }) => DraftLauncherMessage.ChangedLaunchModalOpen({ open }),
						Launched: () => DraftLauncherMessage.RequestedLaunchDaemon(),
						Reset: () => DraftLauncherMessage.RequestedResetLaunchDaemon(),
					},
				}),
			)
	},
})

// The "set up on this host first" banner shown above the form. Pending until the user
// has told us where repositories come from on the selected host, then ready.
const WorkspaceSetupRequirement = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key: string
		readonly hostName: string
		readonly pendingDescription: string
		/** When set, the banner is in its ready state and shows this under the title. */
		readonly readyDescription: string | undefined
		readonly locateLabel: string
		readonly onLocate: () => NoInfer<Msg>
	},
) => {
	if (input.readyDescription) {
		return h.div
			.key(input.key)
			.class(
				'mx-2 mb-4 grid grid-cols-[auto_1fr] items-center gap-3 rounded-md border border-[var(--terminal-success)]/30 bg-[var(--terminal-success)]/5 p-3 sm:grid-cols-[auto_1fr_auto]',
			)
			.children(
				Icon(h, 'CircleCheck', CircleCheck, { class: 'size-4 shrink-0 text-[var(--terminal-success)]' }),
				h.div
					.class('min-w-0 flex-1')
					.children(
						h.p.class('text-sm font-medium').children(`Ready to set up on ${input.hostName}`),
						h.p
							.class('truncate font-mono text-xs text-muted-foreground')
							.attr('title', input.readyDescription)
							.children(input.readyDescription),
					),
				Button(h, {
					class: 'col-start-2 justify-self-start sm:col-start-3',
					type: 'button',
					variant: 'ghost',
					size: 'sm',
				})
					.on('click', () => input.onLocate())
					.children('Change'),
			)
	}

	return h.div
		.key(input.key)
		.class(
			'mx-2 mb-4 grid grid-cols-[auto_1fr] items-start gap-3 rounded-md border border-warning/40 bg-warning/5 p-3 sm:grid-cols-[auto_1fr_auto]',
		)
		.children(
			Icon(h, 'CircleAlert', CircleAlert, { class: 'mt-0.5 size-4 shrink-0 text-warning' }),
			h.div
				.class('min-w-0 flex-1')
				.children(
					h.p.class('text-sm font-medium').children(`This task has not been set up on ${input.hostName} yet`),
					h.p.class('mt-0.5 text-xs text-muted-foreground').children(input.pendingDescription),
				),
			Button(h, {
				class: 'col-start-2 justify-self-start sm:col-start-3',
				type: 'button',
				variant: 'outline',
				size: 'sm',
			})
				.on('click', () => input.onLocate())
				.children(input.locateLabel),
		)
}
