/**
 * WiredMobileNewTaskPage.ui.ts
 *
 * The wired mobile new task page. It owns the react-hook-form instance (`createFormControl`, the same core `useForm`
 * runs), registers it in `useNewTaskFormStore`, and does what the React page did around its sections: host and
 * directory axis preferences, ticket and title derivation, draft saving and the navigation blocker, the submit pipeline
 * and the three dialogs. The sections the React file defined (`MobileSection`, `MobileChoiceGrid`, the host, issue
 * source, name, workflow, worktree, agent, status and footer sections) are view functions of this file: they held no
 * state beyond the sheet flags, which live in the page's Model.
 *
 * Draw it as `WiredMobileNewTaskPage(h, { props: { initialName?, initialSlug?, initialWorkflow?, draftId?,
 * existingDraft?, createdWithExperimentFlags? } })`. It has no events and fills the screen (`MobileAppLayout`).
 *
 * The submit pipeline waits on the user (retry, skip, the draft dialog) through a mailbox object held in the Model, as
 * React held those resolvers in refs.
 */
import { Command, Component, Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema'
import type { CreatedWithExperimentFlags } from '@humanlayer/riptide-api-contract/api/tasks/experiment-flags'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Checkbox } from '@humanlayer/ui/components/checkbox.ui'
import { FastModeToggle } from '@humanlayer/ui/components/fast-mode-toggle.ui'
import { Field, FieldDescription, FieldError, FieldLabel } from '@humanlayer/ui/components/field.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { SaveDraftDialog } from '@humanlayer/ui/components/save-draft-dialog.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Textarea } from '@humanlayer/ui/components/textarea.ui'
import { AGENT_LABELS, AGENT_OPTIONS } from '@humanlayer/ui/constants/agents'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { heldStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { cn } from '@humanlayer/ui/lib/utils'
import { eq } from '@tanstack/db'
import type { useAuth } from '@workos-inc/authkit-react'
import { Effect, Schema, Stream } from 'effect'
import { ChevronUp, Loader2, Monitor, Smartphone, Zap } from 'lucide'
import { createFormControl, type UseFormReturn } from 'react-hook-form'
import { toast } from 'sonner'
import { uuidv7 } from 'uuidv7'

import { createTaskActions } from '@/actions/tasks'
import { getOnlineHostKey } from '@/collections/online-host-key'
import { FastModeWarningDialog } from '@/components/FastModeWarningDialog.ui'
import { GitHubIssueInput } from '@/components/GitHubIssueInput.ui'
import { GitHubIssuePreview } from '@/components/GitHubIssuePreview.ui'
import type { GitHubRepositoryOption } from '@/components/GitHubRepositoryPicker.ui'
import { GitHubRepositoryPicker } from '@/components/GitHubRepositoryPicker.ui'
import { IntegrationCTA } from '@/components/IntegrationCTA.ui'
import { IntegrationNotSetUpNotice } from '@/components/IntegrationNotSetUpNotice.ui'
import { LaunchDaemonEntryPoint } from '@/components/launch-daemon/LaunchDaemonEntryPoint.ui'
import { LaunchDaemonModal } from '@/components/launch-daemon/LaunchDaemonModal.ui'
import {
	type IssueSource,
	normalizeSelectableWorkflow,
	WORKFLOW_OPTIONS,
	type Workflow,
	type WorkspaceTiming,
} from '@/components/new-task-form-v2/sections/shared'
import {
	workflowCreatesImplementationArtifact,
	workflowUsesRpiArtifactPipeline,
} from '@/components/new-task-form-v2/sections/workflow-artifacts'
import type { ExistingTaskDraft, NewTaskFormV2Input } from '@/components/NewTaskFormV2.shared'
import { NewTaskFormV2Schema } from '@/components/NewTaskFormV2.shared'
import { NewTaskFormV2WiredProps } from '@/components/NewTaskFormV2.ui'
import { AuthBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { noLiveQueryRead, syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { readApi } from '@/effect-ui/query.ui'
import { readRouter } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { isHostOnlineStream } from '@/hooks/live-queries/use-is-host-online.ui'
import { hostModelRegistryStream } from '@/hooks/live-queries/use-model-registry.ui'
import { recentDirectoriesOf, recentDirectoriesStream } from '@/hooks/live-queries/useRecentDirectories.ui'
import { type SubmitOperation, type SubmitState, useNewTaskFormStore } from '@/hooks/stores/newTaskFormStore'
import { type AgentType, type ModelType, type ProviderType, useSettingsStore } from '@/hooks/stores/settingsStore'
import { useTaskSettingsStore } from '@/hooks/stores/taskSettingsStore'
import { useWorkspacePreferencesStore } from '@/hooks/stores/workspacePreferencesStore'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { effectiveHostStream, type UseEffectiveHostResult } from '@/hooks/use-effective-host.ui'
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
	LaunchDaemonEvent,
	type LaunchDaemonState,
	launchDaemonView,
	verifiedClaudePathStream,
} from '@/hooks/use-launch-daemon.ui'
import { codelayerSetupHostStream, onCodelayerAgentChange } from '@/hooks/useCodelayerSetupGuard.ui'
import { draftSaveActionFor, saveDraft } from '@/hooks/useDraftSaveActions.ui'
import {
	confirmFastModeToggle,
	decideFastModeToggle,
	fastModeWarningAcknowledgedStream,
} from '@/hooks/useFastModeToggleGuard.ui'
import {
	changeGitHubIssueInput,
	debouncedIssueInputStream,
	ensureRememberedRepositoryKey,
	type GitHubConnectionsResult,
	type GitHubIssuePreviewResult,
	type GitHubRepositoriesResult,
	githubConnectionIds,
	githubConnectionsStream,
	githubIssuePreviewRequest,
	githubIssuePreviewStream,
	githubIssuePreviewSummary,
	githubRepositoriesStream,
	githubRepositoryOptions,
	rememberedRepositoryKeyStream,
	rememberRepositoryKey,
	repositoryKeyOf,
	selectedGitHubRepository,
	usableGitHubConnections,
} from '@/hooks/useGitHubIssuePreviewSource.ui'
import { deriveTicketAutoFetch } from '@/hooks/useTicketAutoFetch'
import { ticketAutoFetchStream } from '@/hooks/useTicketAutoFetch.ui'
import { TITLE_GENERATION_DEBOUNCE_MS } from '@/hooks/useTitleAutoGenerate'
import { type TitleAutoGenerateState, titleAutoGenerateStream } from '@/hooks/useTitleAutoGenerate.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'
import { validateDirectoryExists } from '@/integrations/desktop/filesystem'
import { captureException } from '@/integrations/sentry/sentry'
import {
	getDefaultLaunchConfiguration,
	getDefaultModelForProvider,
	getDefaultSessionEffort,
	getDefaultSessionFastMode,
	getFirstSessionParams,
	getLaunchConfigurationForCodingAgent,
} from '@/lib/auto-advance'
import { createModelRegistry, type ModelRegistry } from '@/lib/model-registry'
import { buildInlineTicketContent, isAtomicTaskCreateVisible } from '@/lib/new-task-form-helpers'
import { resolveNewCodexBackend, resolveNewSessionFastMode } from '@/lib/resolve-new-codex-backend'
import {
	getRejectedTaskCreationError,
	getTaskCreationError,
	isTaskPersistenceUncertain,
} from '@/lib/task-creation-error'
import { generatePrefixedTaskSlug, generateTaskSlug } from '@/lib/task-slug'
import type { DirectoryAxisPreferences } from '@/lib/task-workspace-preferences'
import { isLookupError, type TicketLookupError } from '@/lib/ticket-lookup-error'
import { openCloudUrl, openExternal } from '@/lib/url-opener'
import { isTauri } from '@/lib/utils'
import { MobileBreadcrumb } from '@/mobile/components/pure/MobileBreadcrumb.ui'
import { MobileEffortSelector } from '@/mobile/components/pure/MobileEffortSelector.ui'
import { MobileHostSelector } from '@/mobile/components/pure/MobileHostSelector.ui'
import { MobileModelSelector } from '@/mobile/components/pure/MobileModelSelector.ui'
import { MobileAppLayout } from '@/mobile/layouts/MobileAppLayout.ui'
import { getOrgSettingsUrl } from '@/utils/artifact-links'

type Form = UseFormReturn<NewTaskFormV2Input>
type TicketFetch = ReturnType<typeof deriveTicketAutoFetch>
type StoreState = ReturnType<typeof useNewTaskFormStore.getState>
type SettingsState = ReturnType<typeof useSettingsStore.getState>
type TaskSettingsState = ReturnType<typeof useTaskSettingsStore.getState>
type RecentDirectoriesRead = Stream.Success<ReturnType<typeof recentDirectoriesStream>>
type HostAliases = Stream.Success<ReturnType<typeof hostAliasesStream>>['data']
type CodingAgentSetupHost = Stream.Success<ReturnType<typeof codelayerSetupHostStream>>

const TICKET_PROVIDER_BY_ISSUE_SOURCE: Record<IssueSource, 'linear' | 'jira' | 'github' | undefined> = {
	inline: undefined,
	linear: 'linear',
	jira: 'jira',
	github: 'github',
}

const TASK_CREATION_SYNC_TIMEOUT_TOAST = 'Task creation sync timed out. Check the task list before trying again.'
const LAST_USED_HOST_KEY = 'riptide:lastUsedHostId'
const DEBOUNCE = '300 millis'

const WorkflowSchema = Schema.Literals(['rpi', 'outline_only', 'prd_tdd', 'oneshot', 'freeform'])
const IssueSourceSchema = Schema.Literals(['inline', 'linear', 'jira', 'github'])
const WorkspaceTimingSchema = Schema.Literals(['now', 'later', 'never'])

type Props = typeof NewTaskFormV2WiredProps.Type

const getInitialIssueSource = (existingDraft: ExistingTaskDraft | undefined, fallback: IssueSource): IssueSource => {
	switch (existingDraft?.ticket_provider) {
		case 'linear':
			return 'linear'
		case 'jira':
			return 'jira'
		case 'github':
			return 'github'
		default:
			return existingDraft?.ticket_description ? 'inline' : fallback
	}
}

const normalizeMobileWorkspaceTiming = (timing: WorkspaceTiming, workflow: Workflow): WorkspaceTiming => {
	if (timing === 'now') {
		return workflow === 'oneshot' || workflow === 'freeform' ? 'never' : 'later'
	}
	if (workflow === 'oneshot' && timing === 'later') {
		return 'never'
	}
	if (workflow === 'freeform') {
		return 'never'
	}
	return timing
}

// What the form's `useWatch` calls and `formState.errors` returned.
interface FormValues {
	readonly directory: string
	readonly name: string
	readonly slug: string
	readonly ticketDescription: string
	readonly ticketId: string
	readonly issueSource: IssueSource
	readonly workflow: Workflow
	readonly workspaceTiming: WorkspaceTiming
	readonly codingAgent: AgentType
	readonly provider: ProviderType
	readonly model: string
	readonly effort: string | undefined
	readonly fastMode: boolean | undefined
	readonly ticketIdError: { readonly message: string | undefined } | undefined
	readonly nameError: string | undefined
}

const readFormValues = (form: Form): FormValues => {
	const ticketIdError = form.getFieldState('ticketId').error
	return {
		directory: form.getValues('directory'),
		name: form.getValues('name'),
		slug: form.getValues('slug'),
		ticketDescription: form.getValues('ticketDescription'),
		ticketId: form.getValues('ticketId'),
		issueSource: form.getValues('issueSource'),
		workflow: form.getValues('workflow'),
		workspaceTiming: form.getValues('workspaceTiming'),
		codingAgent: form.getValues('codingAgent'),
		provider: form.getValues('provider'),
		model: form.getValues('model'),
		effort: form.getValues('effort'),
		fastMode: form.getValues('fastMode'),
		ticketIdError: ticketIdError === undefined ? undefined : { message: ticketIdError.message },
		nameError: form.getFieldState('name').error?.message,
	}
}

const sameFormValues = (left: FormValues, right: FormValues) =>
	left.directory === right.directory &&
	left.name === right.name &&
	left.slug === right.slug &&
	left.ticketDescription === right.ticketDescription &&
	left.ticketId === right.ticketId &&
	left.issueSource === right.issueSource &&
	left.workflow === right.workflow &&
	left.workspaceTiming === right.workspaceTiming &&
	left.codingAgent === right.codingAgent &&
	left.provider === right.provider &&
	left.model === right.model &&
	left.effort === right.effort &&
	left.fastMode === right.fastMode &&
	left.ticketIdError?.message === right.ticketIdError?.message &&
	(left.ticketIdError === undefined) === (right.ticketIdError === undefined) &&
	left.nameError === right.nameError

const formValuesStream = (form: Form): Stream.Stream<FormValues> =>
	zustandStream(
		{
			subscribe: (changed) => form.subscribe({ formState: { values: true, errors: true }, callback: changed }),
			getState: () => readFormValues(form),
		},
		(values) => values,
	).pipe(Stream.changesWith(sameFormValues))

// What the page reads from `useNewTaskFormStore`.
interface StoreSnapshot {
	readonly registered: boolean
	readonly submitState: SubmitState
	readonly launchModalOpen: boolean
	readonly saveDraftDialogOpen: boolean
	readonly slugManuallyEdited: boolean
	readonly nameManuallyEdited: boolean
}

const readStore = (state: StoreState): StoreSnapshot => ({
	registered: state.form !== null,
	submitState: state.submitState,
	launchModalOpen: state.launchModalOpen,
	saveDraftDialogOpen: state.saveDraftDialogOpen,
	slugManuallyEdited: state.slugManuallyEdited,
	nameManuallyEdited: state.nameManuallyEdited,
})

const sameStore = (left: StoreSnapshot, right: StoreSnapshot) =>
	left.registered === right.registered &&
	left.submitState === right.submitState &&
	left.launchModalOpen === right.launchModalOpen &&
	left.saveDraftDialogOpen === right.saveDraftDialogOpen &&
	left.slugManuallyEdited === right.slugManuallyEdited &&
	left.nameManuallyEdited === right.nameManuallyEdited

// The settings the page read through `useSettingsStore` selectors.
const settingsOf = (state: SettingsState) => ({
	defaultDirectory: state.defaultDirectory,
	defaultClaudeCodeModel: state.defaultClaudeCodeModel,
	defaultCodelayerProvider: state.defaultCodelayerProvider,
	defaultCodelayerAnthropicModel: state.defaultCodelayerAnthropicModel,
	defaultCodelayerCopilotModel: state.defaultCodelayerCopilotModel,
	defaultCodelayerCodexModel: state.defaultCodelayerCodexModel,
	defaultCodelayerXaiModel: state.defaultCodelayerXaiModel,
	defaultCodelayerFirepassModel: state.defaultCodelayerFirepassModel,
	defaultClaudeCodeEffort: state.defaultClaudeCodeEffort,
	defaultCodelayerAnthropicEffort: state.defaultCodelayerAnthropicEffort,
	defaultCodelayerCodexEffort: state.defaultCodelayerCodexEffort,
	defaultClaudeCodeFastMode: state.defaultClaudeCodeFastMode,
	defaultCodelayerCodexFastMode: state.defaultCodelayerCodexFastMode,
	useFoldCodingAgent: state.useFoldCodingAgent,
	linearEnabled: state.linearEnabled,
	jiraEnabled: state.jiraEnabled,
	linearNeedsReauth: state.linearNeedsReauth,
	jiraNeedsReauth: state.jiraNeedsReauth,
	// Whether this deployment has the keys at all; without them there is nothing to connect.
	linearConfigured: state.linearConfigured,
	jiraConfigured: state.jiraConfigured,
	githubConfigured: state.githubConfigured,
	syncForceMode: state.syncForceMode,
	localDaemonEnabled: state.localDaemonEnabled,
})
type Settings = ReturnType<typeof settingsOf>

const sameSettings = (left: Settings, right: Settings) => {
	const rightValues = new Map(Object.entries(right))
	return Object.entries(left).every(([key, value]) => rightValues.get(key) === value)
}

const taskSettingsOf = (state: TaskSettingsState) => ({
	autoAdvanceQuestionsToResearch: state.autoAdvanceResearchToDesign,
	autoAdvanceStructureOutlineToPR: state.autoAdvanceStructureOutlineToPR,
	autoAdvanceImplementationToPR: state.autoAdvanceImplementationToPR,
	sendArtifactUpdatesToSlack: state.sendArtifactUpdatesToSlack,
})
type TaskSettings = ReturnType<typeof taskSettingsOf>

const sameTaskSettings = (left: TaskSettings, right: TaskSettings) =>
	left.autoAdvanceQuestionsToResearch === right.autoAdvanceQuestionsToResearch &&
	left.autoAdvanceStructureOutlineToPR === right.autoAdvanceStructureOutlineToPR &&
	left.autoAdvanceImplementationToPR === right.autoAdvanceImplementationToPR &&
	left.sendArtifactUpdatesToSlack === right.sendArtifactUpdatesToSlack

// The resolvers the React page kept in refs: a pipeline step waits on one until the user answers.
interface Mailbox {
	saveDraft: ((shouldBlock: boolean) => void) | null
	action: ((action: 'retry' | 'skip') => void) | null
}

// What the ticket queries read before either has answered: nothing fetched, no error.
const IDLE_QUERY = { data: undefined, error: null, isFetching: false }
const IDLE_TICKET_FETCH: TicketFetch = deriveTicketAutoFetch({
	watchedMode: 'inline',
	trimmedJiraId: '',
	linearMetadata: IDLE_QUERY,
	jiraIssue: IDLE_QUERY,
})
// What the GitHub queries read before they have answered: the connections are loading, no preview was asked.
const PENDING_CONNECTIONS = { data: undefined, isLoading: true }
const IDLE_PREVIEW = { data: undefined, isFetching: false, error: null }

const INITIAL_HOST: UseEffectiveHostResult = {
	isReady: false,
	availableHosts: [],
	hasHosts: false,
	hostId: '',
	preferredHostId: '',
	isColocated: false,
	localHostId: null,
	isRemoteHost: false,
}

const INITIAL_USER_INFO: UserInfoState = {
	dbOrganizationId: undefined,
	userId: undefined,
	commitTrackingEnabled: false,
	prTrackingEnabled: false,
	isLoading: true,
}

const INITIAL_TITLE: TitleAutoGenerateState = { isGeneratingTitle: false, generatedTitle: null }

// What the page's `getDefaultSessionEffort` and `getDefaultSessionFastMode` calls were given from the settings.
const launchEffortOf = (
	settings: Pick<
		Settings,
		'defaultClaudeCodeEffort' | 'defaultCodelayerAnthropicEffort' | 'defaultCodelayerCodexEffort'
	>,
	agent: AgentType,
	provider: ProviderType,
	model: string,
	models?: ModelRegistry,
) =>
	getDefaultSessionEffort({
		codingAgent: agent,
		provider,
		model,
		defaultClaudeCodeEffort: settings.defaultClaudeCodeEffort,
		defaultCodelayerAnthropicEffort: settings.defaultCodelayerAnthropicEffort,
		defaultCodelayerCodexEffort: settings.defaultCodelayerCodexEffort,
		models,
	})

const launchFastModeOf = (
	settings: Pick<Settings, 'defaultClaudeCodeFastMode' | 'defaultCodelayerCodexFastMode'>,
	agent: AgentType,
	provider: ProviderType,
	model: string,
	models?: ModelRegistry,
) =>
	getDefaultSessionFastMode({
		codingAgent: agent,
		provider,
		model,
		defaultClaudeCodeFastMode: settings.defaultClaudeCodeFastMode,
		defaultCodelayerCodexFastMode: settings.defaultCodelayerCodexFastMode,
		models,
	})

// `getDefaultModel` of the agent section.
const defaultModelOf = (settings: Settings, agent: AgentType, provider: ProviderType): ModelType => {
	if (agent === 'claude') {
		return settings.defaultClaudeCodeModel
	}
	return getDefaultModelForProvider({
		provider,
		defaultCodelayerAnthropicModel: settings.defaultCodelayerAnthropicModel,
		defaultCodelayerCopilotModel: settings.defaultCodelayerCopilotModel,
		defaultCodelayerCodexModel: settings.defaultCodelayerCodexModel,
		defaultCodelayerXaiModel: settings.defaultCodelayerXaiModel,
		defaultCodelayerFirepassModel: settings.defaultCodelayerFirepassModel,
	})
}

// `useForm({ resolver, defaultValues, reValidateMode: 'onChange' })`: the hook builds its form with the same call.
const createMobileNewTaskForm = (props: Props): Form => {
	const settings = settingsOf(useSettingsStore.getState())
	const taskSettings = useTaskSettingsStore.getState()
	const { existingDraft, initialName, initialSlug, initialWorkflow } = props
	const defaultLaunchConfig = getDefaultLaunchConfiguration({
		defaultAgent: useSettingsStore.getState().defaultAgent,
		defaultClaudeCodeModel: settings.defaultClaudeCodeModel,
		defaultCodelayerProvider: settings.defaultCodelayerProvider,
		defaultCodelayerAnthropicModel: settings.defaultCodelayerAnthropicModel,
		defaultCodelayerCopilotModel: settings.defaultCodelayerCopilotModel,
		defaultCodelayerCodexModel: settings.defaultCodelayerCodexModel,
		defaultCodelayerXaiModel: settings.defaultCodelayerXaiModel,
		defaultCodelayerFirepassModel: settings.defaultCodelayerFirepassModel,
		useFoldCodingAgent: settings.useFoldCodingAgent,
	})
	const defaultWorkflow = normalizeSelectableWorkflow(initialWorkflow ?? taskSettings.v2Workflow)
	const defaultWorkspaceTiming = normalizeMobileWorkspaceTiming(taskSettings.v2WorkspaceTiming, defaultWorkflow)
	const created = createFormControl<NewTaskFormV2Input>({
		resolver: standardSchemaResolver(NewTaskFormV2Schema),
		defaultValues: {
			name: existingDraft?.name ?? initialName ?? '',
			slug: existingDraft?.slug ?? initialSlug ?? (initialName ? generateTaskSlug(initialName) : ''),
			directory: existingDraft?.default_working_directory ?? settings.defaultDirectory,
			issueSource: getInitialIssueSource(existingDraft, taskSettings.v2IssueSource),
			workflow: defaultWorkflow,
			workspaceTiming: defaultWorkspaceTiming,
			ticketDescription: existingDraft?.ticket_description ?? '',
			ticketId: existingDraft?.ticket_id ?? '',
			codingAgent: defaultLaunchConfig.codingAgent,
			provider: defaultLaunchConfig.provider,
			model: defaultLaunchConfig.model,
			effort: launchEffortOf(
				settings,
				defaultLaunchConfig.codingAgent,
				defaultLaunchConfig.provider,
				defaultLaunchConfig.model,
			),
			fastMode: launchFastModeOf(
				settings,
				defaultLaunchConfig.codingAgent,
				defaultLaunchConfig.provider,
				defaultLaunchConfig.model,
			),
		},
		reValidateMode: 'onChange',
	})
	// `useForm` returns the same object plus `formState`; the page reads the form's methods, not that snapshot.
	return { ...created, formState: created.control._formState }
}

// `setForm(form)` in the mount effect, and its cleanup. The flags go first so the store never shows a form with stale flags.
const registerForm = (form: Form, props: Props) =>
	heldStream({
		hold: () => {
			form.control._state.mount = true
			const state = useNewTaskFormStore.getState()
			state.setSlugManuallyEdited(!!props.initialSlug || !!props.existingDraft?.slug)
			state.setNameManuallyEdited(!!props.initialName)
			state.setForm(form)
			return () => {
				const current = useNewTaskFormStore.getState()
				current.setForm(null)
				current.resetUIState()
			}
		},
	})

// `useLocalStorage`'s write: the JSON under the key, and a `storage` event for every reader.
const writeLastUsedHostId = (value: string) => {
	const stringified = JSON.stringify(value)
	window.localStorage.setItem(LAST_USED_HOST_KEY, stringified)
	window.dispatchEvent(new StorageEvent('storage', { key: LAST_USED_HOST_KEY, newValue: stringified }))
}

// What `useLocalStorage` did on mount: write the default for a key nothing stored yet.
const ensureLastUsedHostId = Effect.sync(() => {
	if (window.localStorage.getItem(LAST_USED_HOST_KEY) === null) {
		const stringified = JSON.stringify(null)
		window.localStorage.setItem(LAST_USED_HOST_KEY, stringified)
		window.dispatchEvent(new StorageEvent('storage', { key: LAST_USED_HOST_KEY, newValue: stringified }))
	}
})

const authOf = (auth: ReturnType<typeof useAuth>) => ({
	userId: auth.user?.id ?? null,
	organizationId: auth.organizationId ?? null,
})
type Auth = ReturnType<typeof authOf>

const authNow = (): Auth =>
	hasBridge(AuthBridge) ? authOf(readBridge(AuthBridge)) : { userId: null, organizationId: null }

const isAdminOf = (auth: ReturnType<typeof useAuth>) => auth.roles?.includes('admin') ?? false

const taskActionsOf = () => {
	const sync = readBridge(SyncBridge)
	const syncInternal = readBridge(SyncInternalBridge)
	if (sync === null) {
		throw new Error('useSync must be used within a SyncProvider')
	}
	if (syncInternal === null) {
		throw new Error('useSyncInternal must be used within a SyncProvider')
	}
	const { client } = readApi()
	return createTaskActions(
		sync.tasksCollection,
		sync.sessionsCollection,
		sync.taskOrganizationAclsCollection,
		{
			tasks: {
				create: (input) => client.tasks.create(input),
				createDraft: (input) => client.tasks.createDraft(input),
				update: (input) => client.tasks.update(input),
				archive: (input) => client.tasks.archive(input),
				reassignOwner: (input) => client.tasks.reassignOwner(input),
			},
		},
		syncInternal.confirmTx.tasks,
		syncInternal.confirmTx.sessions,
	)
}

// `applyDirectoryAxisPreferences(hostId, directory)`.
const applyDirectoryAxisPreferences = (form: Form, hostId: string, directory: string) => {
	if (!hostId || !directory) {
		return
	}
	const saved = useWorkspacePreferencesStore.getState().getDirectoryAxisPreferences(hostId, directory)
	if (!saved) {
		return
	}
	const workflow = normalizeSelectableWorkflow(saved.workflow)
	form.setValue('issueSource', saved.issueSource)
	form.setValue('workflow', workflow)
	form.setValue('workspaceTiming', normalizeMobileWorkspaceTiming(saved.workspaceTiming, workflow))
}

// `persistAxisPreferences(partial)`.
const persistAxisPreferences = (
	form: Form,
	hostId: string,
	directory: string,
	partial: Partial<DirectoryAxisPreferences>,
) => {
	if (!hostId || !directory) {
		return
	}
	const preferences = useWorkspacePreferencesStore.getState()
	const saved = preferences.getDirectoryAxisPreferences(hostId, directory)
	const workflow = normalizeSelectableWorkflow(partial.workflow ?? form.getValues('workflow'))
	const workspaceTiming =
		partial.workspaceTiming === undefined
			? (saved?.workspaceTiming ?? form.getValues('workspaceTiming'))
			: normalizeMobileWorkspaceTiming(partial.workspaceTiming, workflow)
	preferences.setDirectoryAxisPreferences(hostId, directory, {
		issueSource: partial.issueSource ?? form.getValues('issueSource'),
		workflow,
		workspaceTiming,
	})
}

// `applyAgentDefaults(agent, provider, model)`.
const applyAgentDefaults = (
	form: Form,
	settings: Settings,
	models: ModelRegistry,
	agent: AgentType,
	provider: ProviderType,
	model: string,
) => {
	form.setValue('effort', launchEffortOf(settings, agent, provider, model, models), {
		shouldDirty: true,
		shouldValidate: true,
	})
	form.setValue('fastMode', launchFastModeOf(settings, agent, provider, model, models), {
		shouldDirty: true,
		shouldValidate: true,
	})
}

const updateOp = (id: string, updates: Parameters<StoreState['updateOperation']>[1]) => {
	useNewTaskFormStore.getState().updateOperation(id, updates)
}

// What the submit handler reads from the page's render: taken from the Model when the user asks.
interface SubmitContext {
	readonly form: Form
	readonly mailbox: Mailbox
	readonly hostId: string
	readonly isColocated: boolean
	readonly linearLookupError: TicketLookupError | null
	readonly linearTicketUrl: string | null
	readonly jiraTicketUrl: string | null
	readonly githubRepository: GitHubRepositoryOption | null
	readonly displayName: string
	readonly displaySlug: string
	readonly authUserId: string | null
	readonly dbOrganizationId: string | undefined
	readonly setAsDefault: boolean
	readonly createdWithExperimentFlags: CreatedWithExperimentFlags | undefined
}

// `waitForUserAction()`: the mailbox holds the resolver until the user answers.
const waitForUserAction = (mailbox: Mailbox) =>
	new Promise<'retry' | 'skip'>((resolve) => {
		mailbox.action = resolve
	})

const reportSubmitFailure = (error: unknown) => {
	console.error('Failed to create task:', error)
	toast.error(getTaskCreationError(error, TASK_CREATION_SYNC_TIMEOUT_TOAST).errorMessage)
}

// The submit handler, as the React page wrote it. Every `return` is the handler's own; `finishSubmit` always follows.
const runSubmit = async (ctx: SubmitContext, rawData: NewTaskFormV2Input) => {
	const { hostId, mailbox } = ctx
	const store = useNewTaskFormStore.getState
	const settings = useSettingsStore.getState()
	const taskSettings = useTaskSettingsStore.getState()
	const { useFoldCodingAgent } = settings
	const { autoAdvanceStructureOutlineToPR, autoAdvanceImplementationToPR, sendArtifactUpdatesToSlack } = taskSettings
	const autoAdvanceQuestionsToResearch = taskSettings.autoAdvanceResearchToDesign
	if (!hostId) {
		return
	}
	if (rawData.issueSource === 'linear' && ctx.linearLookupError) {
		return
	}
	if (store().submitState.isSubmitting) {
		return
	}

	const data: NewTaskFormV2Input = {
		...rawData,
		provider: rawData.codingAgent === 'codelayer' ? 'codex' : rawData.provider,
		workspaceTiming: normalizeMobileWorkspaceTiming(rawData.workspaceTiming, rawData.workflow),
	}
	const isGuidedWorkflow = data.workflow !== 'freeform'
	const usesResearchSequence =
		data.workflow === 'rpi' || data.workflow === 'outline_only' || data.workflow === 'prd_tdd'
	const usesStructureToImplementationSequence =
		data.workflow === 'rpi' || data.workflow === 'outline_only' || data.workflow === 'prd_tdd'
	const shouldLaunchInitialSession = isGuidedWorkflow

	store().startSubmit()
	const taskActions = taskActionsOf()
	const { client } = readApi()
	const sync = readBridge(SyncBridge)
	if (sync === null) {
		throw new Error('useSync must be used within a SyncProvider')
	}
	const { tasksCollection, sessionsCollection } = sync

	try {
		if (ctx.isColocated) {
			const validation = await validateDirectoryExists(data.directory)
			if (!validation.valid) {
				toast.error(validation.error ?? 'Working directory does not exist')
				store().abortSubmit()
				return
			}
		}

		if (ctx.setAsDefault && data.directory) {
			settings.setDefaultDirectory(data.directory)
		}

		const taskId = uuidv7()
		const slug = ctx.displaySlug || generateTaskSlug(data.name)
		const effectiveName = ctx.displayName || data.name
		const ticketIdValue =
			data.issueSource === 'linear' || data.issueSource === 'jira' || data.issueSource === 'github'
				? data.ticketId?.trim()
				: undefined
		const ticketUrlValue =
			data.issueSource === 'linear'
				? (ctx.linearTicketUrl ?? undefined)
				: data.issueSource === 'jira'
					? (ctx.jiraTicketUrl ?? undefined)
					: undefined
		const ticketProvider = TICKET_PROVIDER_BY_ISSUE_SOURCE[data.issueSource]
		const githubRepositoryIdentity =
			data.issueSource === 'github' && ctx.githubRepository
				? {
						githubConnectionId: ctx.githubRepository.connectionId,
						ticketRepositoryId: ctx.githubRepository.repositoryId,
						ticketRepositoryFullName: ctx.githubRepository.fullName,
					}
				: {}
		const inlineTicketContent =
			data.issueSource === 'inline'
				? (buildInlineTicketContent({ effectiveName, description: data.ticketDescription }) ?? undefined)
				: undefined
		const resolvedCodingAgent = resolveNewCodexBackend({
			codingAgent: data.codingAgent,
			useFoldCodingAgent,
		})
		const firstSessionParams = shouldLaunchInitialSession
			? getFirstSessionParams({
					slug: slug || null,
					name: effectiveName,
					autoAdvanceQuestionsToResearch,
					workflow: data.workflow === 'oneshot' ? 'oneshot' : 'rpi',
				})
			: undefined
		const firstSessionId = firstSessionParams ? uuidv7() : undefined
		const firstSessionEventId = firstSessionParams ? uuidv7() : undefined
		const createTaskInput: Parameters<typeof taskActions.createTask>[0] = {
			createdWithExperimentFlags: ctx.createdWithExperimentFlags,
			id: taskId,
			userId: ctx.authUserId ?? '',
			dbOrganizationId: ctx.dbOrganizationId ?? '',
			name: effectiveName,
			slug: slug || undefined,
			defaultWorkingDirectory: data.directory,
			workflowType: data.workflow === 'freeform' ? undefined : data.workflow,
			worktreeTiming: data.workflow === 'freeform' ? undefined : data.workspaceTiming,
			ticketId: ticketIdValue,
			ticketUrl: ticketUrlValue,
			ticketDescription: data.issueSource === 'inline' ? data.ticketDescription?.trim() : undefined,
			ticketContent: inlineTicketContent,
			ticketProvider,
			...githubRepositoryIdentity,
		}
		if (shouldLaunchInitialSession) {
			createTaskInput.setupStatus = 'pending'
			createTaskInput.autoAdvanceQuestionsToResearch = usesResearchSequence
				? autoAdvanceQuestionsToResearch
				: undefined
			createTaskInput.autoAdvanceResearchToDesign = usesResearchSequence
				? autoAdvanceQuestionsToResearch
				: undefined
			createTaskInput.autoAdvancePlanToWorktree =
				data.workflow === 'rpi' ? autoAdvanceStructureOutlineToPR : undefined
			createTaskInput.autoAdvanceWorktreeToImplementation =
				usesStructureToImplementationSequence && data.workspaceTiming === 'later'
					? autoAdvanceStructureOutlineToPR
					: undefined
			createTaskInput.autoAdvanceImplementationToPr =
				data.workflow === 'oneshot'
					? autoAdvanceImplementationToPR
					: usesStructureToImplementationSequence
						? autoAdvanceStructureOutlineToPR
						: undefined
		}

		if (firstSessionParams && firstSessionId && firstSessionEventId) {
			createTaskInput.firstSession = {
				id: firstSessionId,
				eventId: firstSessionEventId,
				title: firstSessionParams.title,
				text: firstSessionParams.prompt,
				workingDirectory: data.directory,
				hostId,
				codingAgent: resolvedCodingAgent,
				provider: data.provider,
				model: data.model,
				effort: data.effort ?? launchEffortOf(settings, data.codingAgent, data.provider, data.model),
				fastMode: resolveNewSessionFastMode({
					codingAgent: data.codingAgent,
					fastMode: data.fastMode ?? launchFastModeOf(settings, data.codingAgent, data.provider, data.model),
					useFoldCodingAgent,
				}),
				permissionsMode: firstSessionParams.permissionsMode,
			}
		}

		const transaction = taskActions.createTask(createTaskInput)

		store().setCreatedTaskId(taskId)

		if (!shouldLaunchInitialSession) {
			try {
				await transaction.isPersisted.promise
			} catch (persistError) {
				if (!isTaskPersistenceUncertain(persistError)) {
					toast.error(getRejectedTaskCreationError(persistError).errorMessage)
					return
				}
				captureException(persistError, { extra: { action: 'createTask', taskId } })
			}
			void readRouter().navigate({ to: '/tasks/$taskId', params: { taskId }, replace: true })
			return
		}

		const createTaskOps: SubmitOperation[] = [
			{ id: 'create-task', name: 'Creating task', status: 'running', scope: 'task' },
		]
		if (inlineTicketContent) {
			createTaskOps.push({ id: 'write-ticket', name: 'Writing ticket.md', status: 'running', scope: 'task' })
		}
		createTaskOps.push({ id: 'launch-session', name: 'Launching session', status: 'running', scope: 'session' })
		store().setOperations(createTaskOps)

		let taskSynced = false
		while (!taskSynced) {
			try {
				await transaction.isPersisted.promise
				updateOp('create-task', { status: 'success' })
				if (inlineTicketContent) {
					updateOp('write-ticket', { status: 'success' })
				}
				updateOp('launch-session', { status: 'success' })
				taskSynced = true
			} catch (persistError) {
				const createIsVisible = isAtomicTaskCreateVisible({
					taskVisible: !!tasksCollection.state.get(taskId),
					firstSessionVisible: firstSessionId ? !!sessionsCollection.state.get(firstSessionId) : undefined,
				})
				if (createIsVisible) {
					updateOp('create-task', { status: 'success' })
					if (inlineTicketContent) {
						updateOp('write-ticket', { status: 'success' })
					}
					updateOp('launch-session', { status: 'success' })
					taskSynced = true
					continue
				}
				updateOp('create-task', {
					status: 'error',
					...getTaskCreationError(
						persistError,
						'Task creation sync timed out. Tap Retry to check again or Skip to continue.',
					),
				})
				const action = await waitForUserAction(mailbox)
				if (action === 'retry') {
					const createIsVisibleNow = isAtomicTaskCreateVisible({
						taskVisible: !!tasksCollection.state.get(taskId),
						firstSessionVisible: firstSessionId
							? !!sessionsCollection.state.get(firstSessionId)
							: undefined,
					})
					if (createIsVisibleNow) {
						updateOp('create-task', { status: 'success' })
						if (inlineTicketContent) {
							updateOp('write-ticket', { status: 'success' })
						}
						updateOp('launch-session', { status: 'success' })
						taskSynced = true
					} else {
						updateOp('create-task', {
							status: 'running',
							errorMessage: undefined,
							resolutionHint: undefined,
						})
					}
				} else {
					updateOp('create-task', { status: 'skipped' })
					taskSynced = true
				}
			}
		}

		const slackNotificationsMuted = workflowUsesRpiArtifactPipeline(data.workflow)
			? !sendArtifactUpdatesToSlack
			: false
		client.tasks.update({ taskId, slackNotificationsMuted }).catch((error) => {
			captureException(error, { extra: { action: 'createTaskSlackNotificationSetting', taskId } })
		})

		void readRouter().navigate({ to: '/tasks/$taskId', params: { taskId }, replace: true })
	} catch (err) {
		reportSubmitFailure(err)
	} finally {
		store().finishSubmit()
	}
}

// What the navigation blocker reads: the values it was registered with, since it runs outside the component.
interface BlockerInput {
	readonly form: Form
	readonly mailbox: Mailbox
	readonly draftId: string | null
	readonly displaySlug: string
	readonly userId: string | null
	readonly dbOrganizationId: string | null
	readonly githubRepository: GitHubRepositoryOption | null
}

type BlockerFn = Parameters<ReturnType<typeof readRouter>['history']['block']>[0]['blockerFn']
type BlockerArgs = Parameters<BlockerFn>[0]

const routeIdOf = (router: ReturnType<typeof readRouter>, location: BlockerArgs['currentLocation']) => {
	const parsed = router.parseLocation(location)
	const [, , foundRoute] = router.getMatchedRoutes(parsed.pathname)
	return foundRoute === undefined ? '__notFound__' : foundRoute.id
}

// `handleSaveDraft()`.
const saveBlockedDraft = (input: BlockerInput) => {
	saveDraft({
		values: input.form.getValues(),
		draftId: input.draftId ?? undefined,
		displaySlug: input.displaySlug,
		taskActions: taskActionsOf(),
		userId: input.userId,
		dbOrganizationId: input.dbOrganizationId,
		githubRepository: input.githubRepository,
	})
}

// `useBlocker({ shouldBlockFn, enableBeforeUnload: false, disabled })`: held for as long as the Subscription is declared.
const draftBlockerStream = (input: BlockerInput): Stream.Stream<never> =>
	heldStream({
		hold: () => {
			const router = readRouter()
			return router.history.block({
				blockerFn: async (args) => {
					if (
						routeIdOf(router, args.currentLocation) === '__notFound__' &&
						routeIdOf(router, args.nextLocation) !== '__notFound__'
					) {
						return false
					}
					if (useNewTaskFormStore.getState().submitState.isSubmitting) {
						return false
					}
					const saveAction = draftSaveActionFor(input.form.getValues(), input.draftId ?? undefined)
					if (saveAction === 'none') {
						return false
					}
					if (saveAction === 'auto-save') {
						try {
							saveBlockedDraft(input)
							return false
						} catch {
							return true
						}
					}
					// Resolves true to keep blocking (stay) or false to let the navigation proceed.
					return new Promise<boolean>((resolve) => {
						input.mailbox.saveDraft = resolve
						useNewTaskFormStore.getState().setSaveDraftDialogOpen(true)
					})
				},
				enableBeforeUnload: false,
			})
		},
	})

const Message = UiSchema.TaggedEnum({
	// What the form, the stores, the providers and the live queries report.
	ChangedFormValues: { values: opaque<FormValues>() },
	ChangedStore: { store: opaque<StoreSnapshot>() },
	ChangedSettings: { settings: opaque<Settings>() },
	ChangedTaskSettings: { taskSettings: opaque<TaskSettings>() },
	ChangedFastModeAcknowledged: { acknowledged: Schema.Boolean },
	ChangedAuth: { auth: opaque<Auth>() },
	ChangedAdmin: { isAdmin: Schema.Boolean },
	ChangedUserInfo: { userInfo: opaque<UserInfoState>() },
	ChangedEffectiveHost: { host: opaque<UseEffectiveHostResult>() },
	ChangedHostAliases: { aliases: opaque<HostAliases>() },
	ChangedRecentDirectories: { read: opaque<RecentDirectoriesRead>() },
	ChangedModels: { models: opaque<ModelRegistry>() },
	ChangedSetupHost: { host: opaque<CodingAgentSetupHost>() },
	ChangedVerifiedClaudePath: { path: Schema.NullOr(Schema.String) },
	ChangedTargetHostOnline: { isOnline: Schema.Boolean },
	ExpiredHostWait: {},
	AppliedLaunchDaemonEvent: { event: opaque<LaunchDaemonEvent>() },
	DebouncedTicketId: { value: Schema.String },
	DebouncedJiraTicketId: { value: Schema.String },
	DebouncedDescription: { value: Schema.String },
	ChangedTicketFetch: { ticket: opaque<TicketFetch>() },
	ChangedTitleGeneration: { title: opaque<TitleAutoGenerateState>() },
	ChangedGitHubConnections: { result: opaque<GitHubConnectionsResult>() },
	ChangedGitHubRepositories: { results: opaque<ReadonlyArray<GitHubRepositoriesResult>>() },
	ChangedGitHubPreview: { result: opaque<GitHubIssuePreviewResult>() },
	DebouncedGitHubIssueInput: { value: Schema.String },
	ChangedRememberedRepositoryKey: { key: Schema.NullOr(Schema.String) },
	ChangedCreatedTask: { exists: Schema.Boolean },
	// What the controls and the children report.
	ClickedIssueSource: { value: IssueSourceSchema },
	UpdatedTicketDescription: { value: Schema.String },
	UpdatedTicketId: { value: Schema.String },
	RequestedOpenSettings: {},
	ClickedResolutionHint: { url: Schema.String },
	PickedGitHubRepository: { repository: opaque<GitHubRepositoryOption>() },
	UpdatedGitHubIssueInput: { value: Schema.String },
	UpdatedName: { value: Schema.String },
	UpdatedSlug: { value: Schema.String },
	ClickedHostButton: {},
	PickedHostSheetHost: { hostId: Schema.String },
	RequestedCloseHostSheet: {},
	UpdatedDirectory: { value: Schema.String },
	BlurredDirectory: {},
	ClickedRecentDirectory: { value: Schema.String },
	ToggledSetAsDefault: { checked: Schema.Boolean },
	ClickedWorkflow: { value: WorkflowSchema },
	ToggledAutoAdvanceQuestions: { checked: Schema.Boolean },
	ToggledAutoAdvanceStructureOutline: { checked: Schema.Boolean },
	ToggledAutoAdvanceImplementation: { checked: Schema.Boolean },
	ToggledSendArtifactUpdates: { checked: Schema.Boolean },
	ClickedWorkspaceTiming: { value: WorkspaceTimingSchema },
	PickedCodingAgent: { value: Schema.String },
	ClickedModelButton: {},
	PickedModelSheetModel: { value: Schema.String },
	RequestedCloseModelSheet: {},
	ClickedEffortButton: {},
	PickedEffortSheetLevel: { value: Schema.String },
	RequestedCloseEffortSheet: {},
	ToggledFastMode: { next: Schema.Boolean },
	RequestedOpenChangeFastModeWarning: { open: Schema.Boolean },
	ConfirmedFastModeWarning: { dontAskAgain: Schema.Boolean },
	RequestedSubmit: {},
	RequestedBack: {},
	ClickedRetryCreateTask: {},
	ClickedRetryOperation: {},
	ClickedSkipOperation: {},
	ClickedSkipToTask: {},
	ClickedLaunchDaemonEntryPoint: {},
	RequestedOpenChangeLaunchModal: { open: Schema.Boolean },
	RequestedLaunchDaemon: {},
	RequestedResetLaunchDaemon: {},
	RequestedSaveDraftDialogSave: {},
	RequestedSaveDraftDialogDiscard: {},
	RequestedCloseSaveDraftDialog: {},
})
type MessageType = typeof Message.Type
type H = Html.H<MessageType>

const Model = Schema.Struct({
	form: opaque<Form>(),
	values: opaque<FormValues>(),
	store: opaque<StoreSnapshot>(),
	settings: opaque<Settings>(),
	taskSettings: opaque<TaskSettings>(),
	fastModeAcknowledged: Schema.Boolean,
	pendingEnableFastMode: Schema.Boolean,
	auth: opaque<Auth>(),
	isAdmin: Schema.Boolean,
	userInfo: opaque<UserInfoState>(),
	host: opaque<UseEffectiveHostResult>(),
	aliases: opaque<HostAliases>(),
	recentRead: opaque<RecentDirectoriesRead>(),
	models: opaque<ModelRegistry>(),
	setupHost: opaque<CodingAgentSetupHost>(),
	verifiedClaudePath: Schema.NullOr(Schema.String),
	launchDaemon: opaque<LaunchDaemonState>(),
	isTargetHostOnline: Schema.Boolean,
	debouncedTicketId: Schema.String,
	debouncedJiraTicketId: Schema.String,
	debouncedDescription: Schema.String,
	ticketFetch: opaque<TicketFetch>(),
	title: opaque<TitleAutoGenerateState>(),
	githubConnections: Schema.NullOr(opaque<GitHubConnectionsResult>()),
	githubRepositoryResults: opaque<ReadonlyArray<GitHubRepositoriesResult>>(),
	githubPreview: Schema.NullOr(opaque<GitHubIssuePreviewResult>()),
	debouncedGitHubIssueInput: Schema.String,
	rememberedRepositoryKey: Schema.NullOr(Schema.String),
	selectedRepositoryKey: Schema.NullOr(Schema.String),
	createdTaskExists: Schema.Boolean,
	hostSheetOpen: Schema.Boolean,
	modelSheetOpen: Schema.Boolean,
	effortSheetOpen: Schema.Boolean,
	setAsDefault: Schema.Boolean,
	mailbox: opaque<Mailbox>(),
})
type ModelState = typeof Model.Type
type Ctx = Component.Update<ModelState, MessageType, never, Props>

const noop = <A>(effect: Effect.Effect<A>) => effect.pipe(Effect.as(Component.noop))

const EnsureLastUsedHostId = Command.make('app/wired-mobile-new-task/EnsureLastUsedHostId', {}, () =>
	noop(ensureLastUsedHostId),
)

const EnsureRememberedRepositoryKey = Command.make('app/wired-mobile-new-task/EnsureRememberedRepositoryKey', {}, () =>
	noop(ensureRememberedRepositoryKey),
)

const RememberRepositoryKey = Command.make(
	'app/wired-mobile-new-task/RememberRepositoryKey',
	{ args: { key: Schema.String } },
	({ key }) => noop(rememberRepositoryKey(key)),
)

// The render-time sync of the derived name and slug back into the form.
const SyncDerivedValues = Command.make(
	'app/wired-mobile-new-task/SyncDerivedValues',
	{ args: { form: opaque<Form>(), name: Schema.NullOr(Schema.String), slug: Schema.NullOr(Schema.String) } },
	({ form, name, slug }) =>
		noop(
			Effect.sync(() => {
				if (name !== null) {
					form.setValue('name', name, { shouldValidate: true })
				}
				if (slug !== null) {
					form.setValue('slug', slug)
				}
			}),
		),
)

// `setGitHubIssueInput` and the ticket field's `onChange`.
const SetTicketId = Command.make(
	'app/wired-mobile-new-task/SetTicketId',
	{ args: { form: opaque<Form>(), value: Schema.String } },
	({ form, value }) => noop(Effect.sync(() => form.setValue('ticketId', value, { shouldValidate: true }))),
)

const SetTicketDescription = Command.make(
	'app/wired-mobile-new-task/SetTicketDescription',
	{ args: { form: opaque<Form>(), value: Schema.String } },
	({ form, value }) => noop(Effect.sync(() => form.setValue('ticketDescription', value))),
)

const SetName = Command.make(
	'app/wired-mobile-new-task/SetName',
	{ args: { form: opaque<Form>(), value: Schema.String } },
	({ form, value }) =>
		noop(
			Effect.sync(() => {
				form.setValue('name', value, { shouldValidate: true })
				useNewTaskFormStore.getState().setNameManuallyEdited(true)
			}),
		),
)

const SetSlug = Command.make(
	'app/wired-mobile-new-task/SetSlug',
	{ args: { form: opaque<Form>(), value: Schema.String } },
	({ form, value }) =>
		noop(
			Effect.sync(() => {
				form.setValue('slug', value)
				useNewTaskFormStore.getState().setSlugManuallyEdited(true)
			}),
		),
)

const SetDirectory = Command.make(
	'app/wired-mobile-new-task/SetDirectory',
	{ args: { form: opaque<Form>(), value: Schema.String } },
	({ form, value }) => noop(Effect.sync(() => form.setValue('directory', value, { shouldValidate: true }))),
)

// `handleDirectoryBlur`.
const ApplyAxisPreferences = Command.make(
	'app/wired-mobile-new-task/ApplyAxisPreferences',
	{ args: { form: opaque<Form>(), hostId: Schema.String } },
	({ form, hostId }) =>
		noop(Effect.sync(() => applyDirectoryAxisPreferences(form, hostId, form.getValues('directory')))),
)

// `handleHostChange`.
const ChangeHost = Command.make(
	'app/wired-mobile-new-task/ChangeHost',
	{ args: { form: opaque<Form>(), hostId: Schema.String } },
	({ form, hostId }) =>
		noop(
			Effect.sync(() => {
				useNewTaskFormStore.getState().setUserSelectedHostId(hostId)
				writeLastUsedHostId(hostId)
				applyDirectoryAxisPreferences(form, hostId, form.getValues('directory'))
			}),
		),
)

const AxisArgs = { form: opaque<Form>(), hostId: Schema.String, directory: Schema.String }

// `handleIssueSourceChange`.
const ChangeIssueSource = Command.make(
	'app/wired-mobile-new-task/ChangeIssueSource',
	{ args: { ...AxisArgs, value: IssueSourceSchema } },
	({ form, hostId, directory, value }) =>
		noop(
			Effect.sync(() => {
				form.setValue('issueSource', value, { shouldValidate: true })
				useTaskSettingsStore.getState().setV2IssueSource(value)
				persistAxisPreferences(form, hostId, directory, { issueSource: value })
			}),
		),
)

// `handleWorkflowChange`.
const ChangeWorkflow = Command.make(
	'app/wired-mobile-new-task/ChangeWorkflow',
	{ args: { ...AxisArgs, value: WorkflowSchema } },
	({ form, hostId, directory, value }) =>
		noop(
			Effect.sync(() => {
				const taskSettings = useTaskSettingsStore.getState()
				form.setValue('workflow', value)
				taskSettings.setV2Workflow(value)

				const currentTiming = form.getValues('workspaceTiming')
				const nextTiming = normalizeMobileWorkspaceTiming(currentTiming, value)
				if (nextTiming !== currentTiming) {
					form.setValue('workspaceTiming', nextTiming)
					taskSettings.setV2WorkspaceTiming(nextTiming)
				}
				persistAxisPreferences(form, hostId, directory, { workflow: value })
			}),
		),
)

// `handleTimingChange`.
const ChangeWorkspaceTiming = Command.make(
	'app/wired-mobile-new-task/ChangeWorkspaceTiming',
	{ args: { ...AxisArgs, value: WorkspaceTimingSchema } },
	({ form, hostId, directory, value }) =>
		noop(
			Effect.sync(() => {
				if (value === 'now') {
					return
				}
				const nextTiming = normalizeMobileWorkspaceTiming(value, form.getValues('workflow'))
				form.setValue('workspaceTiming', nextTiming)
				useTaskSettingsStore.getState().setV2WorkspaceTiming(nextTiming)
				persistAxisPreferences(form, hostId, directory, { workspaceTiming: nextTiming })
			}),
		),
)

const AutoAdvanceKind = Schema.Literals(['questions', 'structure-outline', 'implementation', 'slack'])

// The four switches of the workflow section write their store value.
const SetTaskSetting = Command.make(
	'app/wired-mobile-new-task/SetTaskSetting',
	{ args: { kind: AutoAdvanceKind, checked: Schema.Boolean } },
	({ kind, checked }) =>
		noop(
			Effect.sync(() => {
				const taskSettings = useTaskSettingsStore.getState()
				switch (kind) {
					case 'questions':
						taskSettings.setAutoAdvanceResearchToDesign(checked)
						return
					case 'structure-outline':
						taskSettings.setAutoAdvanceStructureOutlineToPR(checked)
						return
					case 'implementation':
						taskSettings.setAutoAdvanceImplementationToPR(checked)
						return
					case 'slack':
						taskSettings.setSendArtifactUpdatesToSlack(checked)
						return
				}
			}),
		),
)

const DefaultsArgs = { form: opaque<Form>(), settings: opaque<Settings>(), models: opaque<ModelRegistry>() }

// `handleCodingAgentChange`, behind the setup guard of `useCodelayerSetupGuard`: the guard may continue at once or after
// the setup dialog, so the commit reads the settings when it runs.
const ChangeCodingAgent = Command.make(
	'app/wired-mobile-new-task/ChangeCodingAgent',
	{ args: { ...DefaultsArgs, next: opaque<AgentType>(), setupHost: opaque<CodingAgentSetupHost>() } },
	({ form, models, next, setupHost }) =>
		onCodelayerAgentChange({
			next,
			setupHost,
			commit: (agent) => {
				const settings = settingsOf(useSettingsStore.getState())
				const launchConfig = getLaunchConfigurationForCodingAgent({
					codingAgent: agent,
					defaultClaudeCodeModel: settings.defaultClaudeCodeModel,
					defaultCodelayerProvider: settings.defaultCodelayerProvider,
					defaultCodelayerAnthropicModel: settings.defaultCodelayerAnthropicModel,
					defaultCodelayerCopilotModel: settings.defaultCodelayerCopilotModel,
					defaultCodelayerCodexModel: settings.defaultCodelayerCodexModel,
					defaultCodelayerXaiModel: settings.defaultCodelayerXaiModel,
					defaultCodelayerFirepassModel: settings.defaultCodelayerFirepassModel,
					useFoldCodingAgent: settings.useFoldCodingAgent,
				})
				form.setValue('codingAgent', agent)
				form.setValue('provider', launchConfig.provider)
				form.setValue('model', launchConfig.model)
				applyAgentDefaults(form, settings, models, agent, launchConfig.provider, launchConfig.model)
			},
		}).pipe(Effect.as(Component.noop)),
)

// `handleModelChange`.
const ChangeModel = Command.make(
	'app/wired-mobile-new-task/ChangeModel',
	{ args: { ...DefaultsArgs, value: Schema.String } },
	({ form, settings, models, value }) =>
		noop(
			Effect.sync(() => {
				const agent = form.getValues('codingAgent')
				const provider = form.getValues('provider')
				form.setValue('model', value)
				applyAgentDefaults(form, settings, models, agent, provider, value)
			}),
		),
)

const ChangeEffort = Command.make(
	'app/wired-mobile-new-task/ChangeEffort',
	{ args: { form: opaque<Form>(), value: Schema.String } },
	({ form, value }) => noop(Effect.sync(() => form.setValue('effort', value, { shouldDirty: true }))),
)

// `commitFastMode(next)`.
const CommitFastMode = Command.make(
	'app/wired-mobile-new-task/CommitFastMode',
	{ args: { form: opaque<Form>(), next: Schema.Boolean } },
	({ form, next }) => noop(Effect.sync(() => form.setValue('fastMode', next, { shouldDirty: true }))),
)

// The fast mode guard's `confirm`: remember the choice, then enable.
const ConfirmFastMode = Command.make(
	'app/wired-mobile-new-task/ConfirmFastMode',
	{ args: { form: opaque<Form>(), dontAskAgain: Schema.Boolean } },
	({ form, dontAskAgain }) =>
		noop(
			confirmFastModeToggle(
				dontAskAgain,
				Effect.sync(() => form.setValue('fastMode', true, { shouldDirty: true })),
			),
		),
)

// `handleOpenExternal` and the ticket lookup hint's link.
const OpenOrgSettings = Command.make('app/wired-mobile-new-task/OpenOrgSettings', {}, () =>
	noop(
		Effect.sync(() => {
			openCloudUrl(getOrgSettingsUrl())
		}),
	),
)

const OpenResolutionHint = Command.make(
	'app/wired-mobile-new-task/OpenResolutionHint',
	{ args: { url: Schema.String } },
	({ url }) => noop(Effect.promise(() => openExternal(url))),
)

const GoBack = Command.make('app/wired-mobile-new-task/GoBack', {}, () =>
	noop(
		Effect.sync(() => {
			readRouter().history.back()
		}),
	),
)

// `form.handleSubmit(onSubmit)()`: validate, then run the pipeline on the resolver's output.
const SubmitForm = Command.make(
	'app/wired-mobile-new-task/SubmitForm',
	{ args: { context: opaque<SubmitContext>() } },
	({ context }) =>
		noop(
			Effect.promise(async () => {
				const submitted: { data?: NewTaskFormV2Input } = {}
				await context.form.handleSubmit((data) => {
					submitted.data = data
				})()
				if (submitted.data !== undefined) {
					await runSubmit(context, submitted.data)
				}
			}),
		),
)

const UserActionKind = Schema.Literals(['retry-create-task', 'retry-operation', 'skip-operation', 'skip-to-task'])

// The handlers of the status section's buttons: each answers what the pipeline step waits for.
const ResolveUserAction = Command.make(
	'app/wired-mobile-new-task/ResolveUserAction',
	{ args: { kind: UserActionKind, mailbox: opaque<Mailbox>() } },
	({ kind, mailbox }) =>
		noop(
			Effect.sync(() => {
				const state = useNewTaskFormStore.getState()
				switch (kind) {
					case 'retry-create-task':
						if (!state.submitState.createdTaskId) {
							return
						}
						mailbox.action?.('retry')
						mailbox.action = null
						return
					case 'retry-operation':
						mailbox.action?.('retry')
						mailbox.action = null
						return
					case 'skip-operation':
						mailbox.action?.('skip')
						mailbox.action = null
						return
					case 'skip-to-task': {
						mailbox.action?.('skip')
						mailbox.action = null
						const { createdTaskId } = state.submitState
						if (createdTaskId) {
							void readRouter().navigate({
								to: '/tasks/$taskId',
								params: { taskId: createdTaskId },
								replace: true,
							})
						}
						return
					}
				}
			}),
		),
)

// The task row appeared while the create step waits on Retry or Skip: retry for the user.
const RetryOnCreatedTask = Command.make(
	'app/wired-mobile-new-task/RetryOnCreatedTask',
	{ args: { mailbox: opaque<Mailbox>() } },
	({ mailbox }) =>
		noop(
			Effect.sync(() => {
				mailbox.action?.('retry')
				mailbox.action = null
			}),
		),
)

// The hook's `setLaunchModalOpen(open)`.
const WriteLaunchModalOpen = Command.make(
	'app/wired-mobile-new-task/WriteLaunchModalOpen',
	{ args: { open: Schema.Boolean } },
	({ open }) =>
		noop(
			Effect.sync(() => {
				useNewTaskFormStore.getState().setLaunchModalOpen(open)
			}),
		),
)

// `useLaunchDaemon(...).launch`, after its guard: every output line as it happens.
const LaunchLocalDaemon = Command.make(
	'app/wired-mobile-new-task/LaunchLocalDaemon',
	{
		args: {
			syncMode: opaque<Settings['syncForceMode']>(),
			userId: Schema.NullOr(Schema.String),
			organizationId: Schema.NullOr(Schema.String),
			verifiedClaudePath: Schema.NullOr(Schema.String),
		},
		stream: true,
	},
	({ syncMode, userId, organizationId, verifiedClaudePath }) =>
		launchDaemon({
			options: {
				syncMode,
				tokenFactory: (hostId) => readApi().client.auth.daemon.token.create({ hostId }),
				userId,
				organizationId,
			},
			verifiedClaudePath,
		}).pipe(Stream.map((event) => Message.AppliedLaunchDaemonEvent({ event }))),
)

// `handleSaveDraftDialogSave`, then the dialog closes once the save settles (`onOpenChange(false)`).
const SaveDraftFromDialog = Command.make(
	'app/wired-mobile-new-task/SaveDraftFromDialog',
	{ args: { context: opaque<BlockerInput>(), mailbox: opaque<Mailbox>() } },
	({ context, mailbox }) =>
		noop(
			Effect.promise(async () => {
				// When gating a blocked navigation the blocker performs the navigation once we resolve;
				// when opened directly navigate back here.
				const resolve = mailbox.saveDraft
				mailbox.saveDraft = null
				saveBlockedDraft(context)
				if (resolve) {
					resolve(false)
				} else {
					readRouter().history.back()
				}
				useNewTaskFormStore.getState().setSaveDraftDialogOpen(false)
			}),
		),
)

const DiscardDraftFromDialog = Command.make(
	'app/wired-mobile-new-task/DiscardDraftFromDialog',
	{ args: { mailbox: opaque<Mailbox>() } },
	({ mailbox }) =>
		noop(
			Effect.sync(() => {
				const resolve = mailbox.saveDraft
				mailbox.saveDraft = null
				if (resolve) {
					resolve(false)
					return
				}
				readRouter().history.back()
			}),
		),
)

// `handleSaveDraftDialogOpenChange(false)`: dismissed without Save or Discard keeps the user on the page.
const CloseSaveDraftDialog = Command.make(
	'app/wired-mobile-new-task/CloseSaveDraftDialog',
	{ args: { mailbox: opaque<Mailbox>() } },
	({ mailbox }) =>
		noop(
			Effect.sync(() => {
				useNewTaskFormStore.getState().setSaveDraftDialogOpen(false)
				const resolve = mailbox.saveDraft
				mailbox.saveDraft = null
				resolve?.(true)
			}),
		),
)

// What the React page derived during render from the form, the stores and the queries.
const githubOf = (model: ModelState, props: Props) => {
	const connections = model.githubConnections ?? PENDING_CONNECTIONS
	const usableConnections = usableGitHubConnections(connections)
	const { repositories, selectableRepositories } = githubRepositoryOptions(
		usableConnections,
		model.githubRepositoryResults,
	)
	const summary = githubIssuePreviewSummary({
		issueInput: model.values.ticketId,
		isConfigured: model.settings.githubConfigured,
		connections,
		repositoryResults: model.githubRepositoryResults,
		preview: model.githubPreview ?? IDLE_PREVIEW,
		usableConnections,
		selectableRepositories,
	})
	const selectedRepository = selectedGitHubRepository({
		selectableRepositories,
		selectedRepositoryKey: model.selectedRepositoryKey,
		rememberedRepositoryKey: model.rememberedRepositoryKey,
		initialRepositoryId: props.existingDraft?.ticket_repository_id,
		initialConnectionId: props.existingDraft?.github_connection_id,
	})
	return { ...summary, repositories, selectableRepositories, selectedRepository }
}

const derive = (model: ModelState, props: Props) => {
	const { values, store, ticketFetch, title } = model
	const github = githubOf(model, props)
	const githubName = github.preview
		? `[${github.preview.repository.fullName}#${github.preview.issueNumber}] ${github.preview.title}`
		: null
	const githubSlug = github.preview
		? generatePrefixedTaskSlug(
				`${github.preview.repository.fullName.replace('/', '-')}-${github.preview.issueNumber}-`.toLowerCase(),
				github.preview.title,
			)
		: null
	const ticketDerivedNameByIssueSource = {
		inline: null,
		linear: ticketFetch.linearName,
		jira: ticketFetch.jiraName,
		github: githubName,
	} satisfies Record<IssueSource, string | null>
	const ticketDerivedSlugByIssueSource = {
		inline: null,
		linear: ticketFetch.linearSlug,
		jira: ticketFetch.jiraSlug,
		github: githubSlug,
	} satisfies Record<IssueSource, string | null>
	const ticketDerivedName = ticketDerivedNameByIssueSource[values.issueSource]
	const ticketDerivedSlug = ticketDerivedSlugByIssueSource[values.issueSource]
	const displayName = store.nameManuallyEdited
		? values.name
		: (ticketDerivedName ?? title.generatedTitle ?? values.name)
	const displaySlug = store.slugManuallyEdited ? values.slug : (ticketDerivedSlug ?? generateTaskSlug(displayName))

	const launchState = launchDaemonView(model.launchDaemon, model.isTargetHostOnline)
	const isRunning = isLaunchDaemonRunning(launchState)
	const canLaunch = canLaunchDaemon({
		userId: model.auth.userId,
		organizationId: model.auth.organizationId,
		localDaemonEnabled: model.settings.localDaemonEnabled,
		isRunning,
	})

	return {
		github,
		displayName,
		displaySlug,
		linearLookupBlocked: values.issueSource === 'linear' && !!ticketFetch.linearLookupError,
		launchState,
		isRunning,
		canLaunch,
	}
}
type Derived = ReturnType<typeof derive>

const submitContextOf = (model: ModelState, derived: Derived, props: Props): SubmitContext => ({
	form: model.form,
	mailbox: model.mailbox,
	hostId: model.host.hostId,
	isColocated: model.host.isColocated,
	linearLookupError: model.ticketFetch.linearLookupError,
	linearTicketUrl: model.ticketFetch.linearTicketUrl,
	jiraTicketUrl: model.ticketFetch.jiraTicketUrl,
	githubRepository: derived.github.selectedRepository,
	displayName: derived.displayName,
	displaySlug: derived.displaySlug,
	authUserId: model.auth.userId,
	dbOrganizationId: model.userInfo.dbOrganizationId,
	setAsDefault: model.setAsDefault,
	createdWithExperimentFlags: props.createdWithExperimentFlags,
})

const blockerInputOf = (model: ModelState, derived: Derived, props: Props): BlockerInput => ({
	form: model.form,
	mailbox: model.mailbox,
	draftId: props.draftId ?? null,
	displaySlug: derived.displaySlug,
	userId: model.userInfo.userId ?? null,
	dbOrganizationId: model.userInfo.dbOrganizationId ?? null,
	githubRepository: derived.github.selectedRepository,
})

// Every change to the Model goes through here: the derived name and slug are written back to the form, as the render
// did, and a created task that appears while the create step waits retries it.
const settle = ($: Ctx, fields: Partial<ModelState>) => {
	const next: ModelState = { ...$.model, ...fields }
	const step = $.evolve(fields)
	if (!next.store.registered) {
		return step
	}
	const derived = derive(next, $.props)
	const name = derived.displayName && derived.displayName !== next.values.name ? derived.displayName : null
	const slug = derived.displaySlug && derived.displaySlug !== next.values.slug ? derived.displaySlug : null
	const synced =
		name === null && slug === null ? step : step.run(SyncDerivedValues.make({ form: next.form, name, slug }))
	const createStatus = next.store.submitState.operations.find((op) => op.id === 'create-task')?.status
	return next.createdTaskExists && createStatus === 'error'
		? synced.run(RetryOnCreatedTask.make({ mailbox: next.mailbox }))
		: synced
}

// A control writes the form through a Command and the form reports it a message later: the Model takes it at once.
const withValues = ($: Ctx, values: Partial<FormValues>) => ({ values: { ...$.model.values, ...values } })

const initialModel = (props: Props): ModelState => {
	const form = createMobileNewTaskForm(props)
	const values = readFormValues(form)
	const settings = useSettingsStore.getState()
	const auth = authNow()
	return {
		form,
		values,
		store: readStore(useNewTaskFormStore.getState()),
		settings: settingsOf(settings),
		taskSettings: taskSettingsOf(useTaskSettingsStore.getState()),
		fastModeAcknowledged: settings.fastModeWarningAcknowledged,
		pendingEnableFastMode: false,
		auth,
		isAdmin: hasBridge(AuthBridge) ? isAdminOf(readBridge(AuthBridge)) : false,
		userInfo: INITIAL_USER_INFO,
		host: INITIAL_HOST,
		aliases: undefined,
		recentRead: noLiveQueryRead(),
		models: createModelRegistry(null),
		setupHost: null,
		verifiedClaudePath: null,
		launchDaemon: createInitialLaunchDaemonState(),
		isTargetHostOnline: true,
		debouncedTicketId: values.ticketId,
		debouncedJiraTicketId: values.issueSource === 'jira' ? values.ticketId : '',
		debouncedDescription: values.ticketDescription.trim(),
		ticketFetch: IDLE_TICKET_FETCH,
		title: INITIAL_TITLE,
		githubConnections: null,
		githubRepositoryResults: [],
		githubPreview: null,
		debouncedGitHubIssueInput: values.ticketId,
		rememberedRepositoryKey: null,
		selectedRepositoryKey: null,
		createdTaskExists: false,
		hostSheetOpen: false,
		modelSheetOpen: false,
		effortSheetOpen: false,
		setAsDefault: false,
		mailbox: { saveDraft: null, action: null },
	}
}

// Format host name with alias.
const formatHostName = (aliases: HostAliases, host: { host_id: string; host_name: string | null }): string => {
	const shortKey = host.host_id?.substring(0, 6) ?? 'unknown'
	const alias = aliases?.find((candidate) => candidate.hostId === host.host_id)
	if (alias) {
		return `${alias.displayName} (${shortKey})`
	}
	return host.host_name ? `${host.host_name} (${shortKey})` : shortKey
}

const sectionTitle = (h: H, label: string, eyebrow?: string) =>
	h.div
		.class('space-y-1')
		.children(
			eyebrow && h.p.class('text-[10px] uppercase tracking-[0.18em] text-muted-foreground').children(eyebrow),
			h.h2.class('text-sm font-semibold leading-5 text-foreground').children(label),
		)

const MobileSection = <C extends View.Children<MessageType>>(
	h: H,
	input: {
		readonly title: string
		readonly eyebrow?: string
		readonly footer?: string | undefined
		readonly children: C
	},
) =>
	h.section
		.class('bg-accent/5')
		.children(
			h.div.class('px-4 pt-3').children(sectionTitle(h, input.title, input.eyebrow)),
			h.div.class('space-y-4 px-4 py-4').children(input.children),
			input.footer && h.div.class('px-4 pb-3 text-xs text-muted-foreground').children(input.footer),
		)

interface MobileChoiceOption<T extends string> {
	readonly value: T
	readonly label: string
	readonly description?: string | undefined
	readonly disabledReason?: string | undefined
	readonly badge?: string | undefined
}

const MobileChoiceGrid = <T extends string>(
	h: H,
	input: {
		readonly options: ReadonlyArray<MobileChoiceOption<T>>
		readonly selected: T
		readonly onSelect: (value: T) => MessageType
		readonly disabled?: boolean | undefined
	},
) =>
	h.div.class('grid grid-cols-1 gap-2').children(
		input.options.map((option) => {
			const isSelected = input.selected === option.value
			const isDisabled = input.disabled === true || !!option.disabledReason
			return h.button
				.key(option.value)
				.attrs({ type: 'button', 'aria-pressed': String(isSelected) })
				.disabled(isDisabled)
				.class(
					cn(
						'min-h-14 rounded-none px-3 py-2 text-left transition-colors',
						'flex items-start justify-between gap-3',
						isSelected
							? 'bg-accent/20 text-foreground'
							: 'bg-accent/10 text-foreground active:bg-accent/20',
						isDisabled && 'cursor-not-allowed opacity-55',
					),
				)
				.on('click', () => (isDisabled ? undefined : input.onSelect(option.value)))
				.children(
					h.span.class('min-w-0 space-y-0.5').children(
						h.span.class('flex items-center gap-2 text-sm font-medium leading-5').children(
							option.label,
							option.badge &&
								Badge(h, {
									variant: 'secondary',
									class: 'rounded-none border-0 bg-accent/15 px-1.5 py-0 text-[10px]',
								}).children(option.badge),
						),
						option.description &&
							h.span.class('block text-xs leading-4 text-muted-foreground').children(option.description),
						option.disabledReason &&
							h.span
								.class('block text-xs leading-4 text-muted-foreground')
								.children(option.disabledReason),
					),
					isSelected && h.span.class('mt-1 size-2 shrink-0 bg-[var(--terminal-accent)]'),
				)
		}),
	)

const hostDirectorySection = (h: H, model: ModelState) => {
	const { values, settings, host, aliases, store } = model
	const isSubmitting = store.submitState.isSubmitting
	const { availableHosts, hostId, isColocated } = host
	const directory = values.directory
	const recentDirectories = recentDirectoriesOf(model.recentRead.data)

	const showSetAsDefaultCheckbox = directory !== '' && directory !== settings.defaultDirectory
	const hasMultipleHosts = availableHosts.length > 1
	const showRecentDirectories = recentDirectories.length > 0
	const selectedHost = availableHosts.find((candidate) => candidate.host_id === hostId)
	const hostOptions = availableHosts.map((candidate) => ({
		key: getOnlineHostKey(candidate),
		value: candidate.host_id,
		label: formatHostName(aliases, candidate),
	}))

	return MobileSection(h, {
		title: 'Workspace',
		eyebrow: 'Where the agent runs',
		footer:
			isTauri() && !isColocated ? 'Remote hosts use typed paths. Directory browsing is unavailable.' : undefined,
		children: [
			hasMultipleHosts &&
				Button(h, {
					type: 'button',
					variant: 'ghost',
					class: 'h-12 w-full justify-between rounded-none border-0 bg-accent/10 px-3 text-left active:bg-accent/20',
				})
					.key('host-button')
					.disabled(isSubmitting)
					.on('click', Message.ClickedHostButton())
					.children(
						h.span
							.class('flex min-w-0 items-center gap-2')
							.children(
								Icon(h, 'Monitor', Monitor, { class: 'size-3.5 shrink-0 text-muted-foreground' }),
								h.span
									.class('min-w-0')
									.children(
										h.span
											.class('block text-xs uppercase tracking-[0.14em] text-muted-foreground')
											.children('Host'),
										h.span
											.class('block truncate text-sm font-medium')
											.children(
												selectedHost
													? formatHostName(aliases, selectedHost)
													: 'Select a host...',
											),
									),
							),
						Icon(h, 'ChevronUp', ChevronUp, { class: 'size-4 shrink-0 text-muted-foreground' }),
					),
			hasMultipleHosts &&
				MobileHostSelector(h, {
					props: { open: model.hostSheetOpen, value: hostId, options: hostOptions },
					onEmit: {
						Picked: ({ value }) => Message.PickedHostSheetHost({ hostId: value }),
						RequestedClose: () => Message.RequestedCloseHostSheet(),
					},
				}),

			Field(h).children(
				FieldLabel(h).children('Directory'),
				Input(h, { class: 'h-11 border-0 bg-accent/10 text-base font-mono' })
					.attrs({ placeholder: '/path/to/repository' })
					.value(directory ?? '')
					.disabled(isSubmitting)
					.on('input', ({ value }) => Message.UpdatedDirectory({ value }))
					.on('blur', Message.BlurredDirectory()),
				FieldDescription(h).children('The repository or directory to use for this task.'),
			),

			showRecentDirectories &&
				h.div.class('space-y-2').children(
					h.p
						.class('text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground')
						.children('Recent'),
					h.div
						.class(
							'flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden',
						)
						.children(
							recentDirectories.slice(0, 8).map((recent) =>
								Button(h, {
									type: 'button',
									variant: 'ghost',
									size: 'sm',
									class: 'h-9 max-w-[240px] shrink-0 rounded-none border-0 bg-accent/10 px-2 font-mono text-xs active:bg-accent/20',
								})
									.key(recent)
									.disabled(isSubmitting)
									.on('click', () => Message.ClickedRecentDirectory({ value: recent }))
									.children(h.span.class('truncate').children(recent)),
							),
						),
				),

			showSetAsDefaultCheckbox &&
				h.label.class('flex min-h-11 items-center gap-3 rounded-none bg-accent/10 px-3 py-2').children(
					Checkbox(h, {
						key: 'set-as-default',
						checked: model.setAsDefault,
						onCheckedChange: (checked) => Message.ToggledSetAsDefault({ checked: checked === true }),
						disabled: isSubmitting,
					}),
					h.span
						.class('text-sm leading-5 text-muted-foreground')
						.children('Use this as the default directory.'),
				),
		],
	})
}

// An issue source's choice description: that this deployment lacks it, what it imports, or how to connect it.
const mobileSourceDescription = (
	configured: boolean,
	enabled: boolean,
	enabledDescription: string,
	connectDescription: string,
): string => {
	if (!configured) {
		return 'Not set up on this instance.'
	}
	return enabled ? enabledDescription : connectDescription
}

const issueSourceSection = (h: H, model: ModelState, derived: Derived) => {
	const { values, settings, isAdmin, store, ticketFetch } = model
	const { issueSource, ticketDescription, ticketId, ticketIdError } = values
	const isSubmitting = store.submitState.isSubmitting
	const { github } = derived
	const githubEnabled = github.isEnabled
	const {
		linearEnabled,
		jiraEnabled,
		linearNeedsReauth,
		jiraNeedsReauth,
		linearConfigured,
		jiraConfigured,
		githubConfigured,
	} = settings
	const settingsUrl = getOrgSettingsUrl()
	const onOpenSettings = () => Message.RequestedOpenSettings()

	const sourceOptions: MobileChoiceOption<IssueSource>[] = [
		{ value: 'inline', label: 'Describe', description: 'Write the task here.' },
		{
			value: 'linear',
			label: 'Linear',
			description: mobileSourceDescription(
				linearConfigured,
				linearEnabled,
				'Import ticket details.',
				'Connect Linear in settings.',
			),
		},
		{
			value: 'jira',
			label: 'Jira',
			description: mobileSourceDescription(
				jiraConfigured,
				jiraEnabled,
				'Import issue details.',
				'Connect Jira in settings.',
			),
		},
		{
			value: 'github',
			label: 'GitHub',
			description: mobileSourceDescription(
				githubConfigured,
				githubEnabled,
				'Preview an installed issue.',
				'Connect GitHub in settings.',
			),
		},
	]

	const ticketError = ticketIdError ?? ticketFetch.linearLookupError ?? undefined

	return MobileSection(h, {
		title: 'Task Source',
		eyebrow: 'What should we build?',
		children: [
			MobileChoiceGrid(h, {
				options: sourceOptions,
				selected: issueSource,
				onSelect: (value) => Message.ClickedIssueSource({ value }),
				disabled: isSubmitting,
			}),

			issueSource === 'inline' &&
				Field(h).children(
					FieldLabel(h).children('Description'),
					Textarea(h, { class: 'min-h-36 border-0 bg-accent/10 text-base leading-6' })
						.attrs({ placeholder: 'Describe what you want to build...', rows: '7' })
						.value(ticketDescription ?? '')
						.disabled(isSubmitting)
						.on('input', ({ value }) => Message.UpdatedTicketDescription({ value })),
				),

			issueSource === 'linear' &&
				!linearConfigured &&
				IntegrationNotSetUpNotice(h, { name: 'Linear' }).key('linear-not-set-up'),
			issueSource === 'linear' &&
				linearConfigured &&
				!linearEnabled &&
				IntegrationCTA(h, {
					key: 'linear-cta',
					props: { name: 'Linear', needsReauth: linearNeedsReauth, isAdmin, settingsUrl },
					onEmit: { RequestedOpenSettings: onOpenSettings },
				}),

			issueSource === 'jira' &&
				!jiraConfigured &&
				IntegrationNotSetUpNotice(h, { name: 'Jira' }).key('jira-not-set-up'),
			issueSource === 'jira' &&
				jiraConfigured &&
				!jiraEnabled &&
				IntegrationCTA(h, {
					key: 'jira-cta',
					props: { name: 'Jira', needsReauth: jiraNeedsReauth, isAdmin, settingsUrl },
					onEmit: { RequestedOpenSettings: onOpenSettings },
				}),

			issueSource === 'github' &&
				!githubConfigured &&
				IntegrationNotSetUpNotice(h, { name: 'GitHub' }).key('github-not-set-up'),
			issueSource === 'github' &&
				githubConfigured &&
				!githubEnabled &&
				h.div.class('space-y-2').children(
					IntegrationCTA(h, {
						key: 'github-cta',
						props: { name: 'GitHub', needsReauth: false, isAdmin, settingsUrl },
						onEmit: { RequestedOpenSettings: onOpenSettings },
					}),
					github.disabledReason && h.p.class('text-xs text-muted-foreground').children(github.disabledReason),
				),

			issueSource === 'linear' &&
				linearConfigured &&
				linearEnabled &&
				Field(h)
					.key('linear-ticket')
					.attr('data-invalid', String(!!ticketError))
					.children(
						FieldLabel(h).children('Linear Ticket ID or URL'),
						h.div.class('relative').children(
							Input(h, { class: 'h-11 border-0 bg-accent/10 pr-9 text-base font-mono' })
								.attrs({
									placeholder: 'ENG-123 or Linear issue URL',
									'aria-invalid': String(!!ticketError),
								})
								.value(ticketId ?? '')
								.disabled(isSubmitting)
								.on('input', ({ value }) => Message.UpdatedTicketId({ value })),
							ticketFetch.isFetchingTicket &&
								SyncGridAnimation(h, {
									variant: 'snake',
									size: 'sm',
									speed: 120,
									class: 'absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground',
								}),
						),
						ticketError && FieldError(h, { errors: [ticketError] }),
						ticketError &&
							isLookupError(ticketError) &&
							ticketError.resolutionHint &&
							h.p
								.class('text-xs text-destructive')
								.children(
									ticketError.resolutionHint.text,
									' ',
									h.button
										.attr('type', 'button')
										.class('underline')
										.on('click', Message.RequestedOpenSettings())
										.children(ticketError.resolutionHint.anchorText),
								),
					),

			issueSource === 'jira' &&
				jiraConfigured &&
				jiraEnabled &&
				Field(h)
					.key('jira-ticket')
					.attr('data-invalid', String(!!ticketError))
					.children(
						FieldLabel(h).children('Jira Ticket Key'),
						h.div.class('relative').children(
							Input(h, { class: 'h-11 border-0 bg-accent/10 pr-9 text-base font-mono' })
								.attrs({ placeholder: 'PROJ-123', 'aria-invalid': String(!!ticketError) })
								.value(ticketId ?? '')
								.disabled(isSubmitting)
								.on('input', ({ value }) => Message.UpdatedTicketId({ value })),
							ticketFetch.isFetchingJiraTicket &&
								SyncGridAnimation(h, {
									variant: 'snake',
									size: 'sm',
									speed: 120,
									class: 'absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground',
								}),
						),
						ticketError && FieldError(h, { errors: [ticketError] }),
					),

			issueSource === 'github' &&
				githubEnabled &&
				h.div.class('space-y-4').children(
					GitHubRepositoryPicker(h, {
						parent: Field(h).children(FieldLabel(h).children('Installed repository')),
						repositories: github.repositories,
						selectedRepositoryId: github.selectedRepository?.repositoryId ?? null,
						onSelect: (repository) => Message.PickedGitHubRepository({ repository }),
						disabled: isSubmitting,
					}),
					GitHubIssueInput(h, {
						value: ticketId ?? '',
						onChange: (value) => Message.UpdatedGitHubIssueInput({ value }),
						isFetching: github.isFetchingPreview,
						disabled: isSubmitting,
						error: github.inputError,
					}),
					github.preview && GitHubIssuePreview(h, { props: { preview: github.preview } }),
				),
		],
	})
}

const nameSlugSection = (h: H, model: ModelState, derived: Derived) => {
	const { values, store, title } = model
	const isSubmitting = store.submitState.isSubmitting
	const { nameError } = values
	const effectiveName = derived.displayName || values.name || ''
	const effectiveSlug = derived.displaySlug || values.slug || ''

	return MobileSection(h, {
		title: 'Name',
		eyebrow: 'How it appears in the task list',
		children: [
			Field(h)
				.attr('data-invalid', String(!!nameError))
				.children(
					FieldLabel(h).children('Task name'),
					h.div.class('relative').children(
						Input(h, { class: 'h-11 border-0 bg-accent/10 pr-9 text-base' })
							.attrs({ placeholder: 'Task name...' })
							.value(effectiveName)
							.disabled(isSubmitting)
							.on('input', ({ value }) => Message.UpdatedName({ value })),
						title.isGeneratingTitle &&
							SyncGridAnimation(h, {
								variant: 'snake',
								size: 'sm',
								speed: 120,
								class: 'absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground',
							}),
					),
					nameError && FieldError(h, { errors: [{ message: nameError }] }),
				),

			Field(h).children(
				FieldLabel(h).children('Slug'),
				Input(h, { class: 'h-11 border-0 bg-accent/10 text-base font-mono' })
					.attrs({ placeholder: 'task-slug' })
					.value(effectiveSlug)
					.disabled(isSubmitting)
					.on('input', ({ value }) => Message.UpdatedSlug({ value })),
				FieldDescription(h).children('Auto-generated from the name unless you edit it.'),
			),
		],
	})
}

const switchRow = (
	h: H,
	input: {
		readonly label: string
		readonly checked: boolean
		readonly disabled: boolean
		readonly onChange: (checked: boolean) => MessageType
	},
) =>
	h.label
		.class('flex min-h-12 items-center justify-between gap-3 rounded-none bg-accent/10 px-3 py-2')
		.children(
			h.span.class('text-sm leading-5').children(input.label),
			Switch(h, { checked: input.checked, disabled: input.disabled, onCheckedChange: input.onChange }),
		)

const workflowSection = (h: H, model: ModelState) => {
	const { values, taskSettings, store } = model
	const isSubmitting = store.submitState.isSubmitting
	const { workflow } = values

	const workflowOptions: MobileChoiceOption<Workflow>[] = WORKFLOW_OPTIONS.map((option) => ({
		value: option.value,
		label: option.label,
		description: option.description,
		badge: option.badge,
	}))
	const showRpiAutoAdvanceControls = workflowUsesRpiArtifactPipeline(workflow)
	const showOneshotAutoAdvanceControls = workflowCreatesImplementationArtifact(workflow)
	const showSlackArtifactNotificationPreference = workflowUsesRpiArtifactPipeline(workflow)

	return MobileSection(h, {
		title: 'Workflow',
		eyebrow: 'How the task should proceed',
		children: [
			MobileChoiceGrid(h, {
				options: workflowOptions,
				selected: normalizeSelectableWorkflow(workflow),
				onSelect: (value) => Message.ClickedWorkflow({ value }),
				disabled: isSubmitting,
			}),

			showRpiAutoAdvanceControls &&
				h.div.class('space-y-2').children(
					switchRow(h, {
						label: 'Auto-advance questions -> research -> design',
						checked: taskSettings.autoAdvanceQuestionsToResearch,
						disabled: isSubmitting,
						onChange: (checked) => Message.ToggledAutoAdvanceQuestions({ checked }),
					}).key('questions'),
					workflow === 'rpi' &&
						switchRow(h, {
							label: 'Auto-advance plan -> worktree -> implementation -> PR',
							checked: taskSettings.autoAdvanceStructureOutlineToPR,
							disabled: isSubmitting,
							onChange: (checked) => Message.ToggledAutoAdvanceStructureOutline({ checked }),
						}).key('structure-outline'),
				),

			showOneshotAutoAdvanceControls &&
				switchRow(h, {
					label: 'Open a PR when implementation completes',
					checked: taskSettings.autoAdvanceImplementationToPR,
					disabled: isSubmitting,
					onChange: (checked) => Message.ToggledAutoAdvanceImplementation({ checked }),
				}).key('implementation'),

			showSlackArtifactNotificationPreference &&
				switchRow(h, {
					label: 'Send new artifacts and comments to Slack',
					checked: taskSettings.sendArtifactUpdatesToSlack,
					disabled: isSubmitting,
					onChange: (checked) => Message.ToggledSendArtifactUpdates({ checked }),
				}).key('slack'),
		],
	})
}

const worktreeTimingSection = (h: H, model: ModelState) => {
	const { values, store } = model
	const isSubmitting = store.submitState.isSubmitting
	const { workflow } = values
	const selectedTiming = normalizeMobileWorkspaceTiming(values.workspaceTiming ?? 'later', workflow ?? 'freeform')

	const options: MobileChoiceOption<WorkspaceTiming>[] = [
		{
			value: 'now',
			label: 'Now',
			description: 'Create worktrees before starting.',
			disabledReason: 'worktree:now is disabled on mobile for now.',
		},
		{
			value: 'later',
			label: 'Later',
			description: 'Set up worktrees after planning.',
			disabledReason: workflow === 'oneshot' ? 'Oneshot has no deferred worktree step.' : undefined,
		},
		{ value: 'never', label: 'Never', description: 'Use the base directory only.' },
	]

	return MobileSection(h, {
		title: 'Worktrees',
		eyebrow: 'Mobile-safe setup',
		footer: 'To create worktrees immediately, use the desktop new-task page. Mobile will only create them later or skip them.',
		children: [
			MobileChoiceGrid(h, {
				options,
				selected: selectedTiming,
				onSelect: (value) => Message.ClickedWorkspaceTiming({ value }),
				disabled: isSubmitting,
			}),
		],
	})
}

// The model the sheet shows for the current agent and provider, and what that model can do.
const agentSelectionOf = (model: ModelState) => {
	const { values, settings, models } = model
	const { codingAgent, provider, effort, fastMode } = values
	const filteredModels = models.optionsFor({ agent: codingAgent, provider })
	const modelIsSelectable = filteredModels.some((option) => option.value === values.model)
	const selectedModel = modelIsSelectable ? values.model : defaultModelOf(settings, codingAgent, provider)
	const selectedModelLabel = models.labelOf({ agent: codingAgent, provider, model: selectedModel })
	const capabilities = models.capabilitiesOf({ agent: codingAgent, provider, model: selectedModel })
	const effortCapability = capabilities.effort
	const fastModeCapability = capabilities.fastMode

	const selectedEffort =
		!effortCapability.supported || !codingAgent || !provider || !selectedModel
			? undefined
			: effort && effortCapability.levels.some((level) => level === effort)
				? effort
				: launchEffortOf(settings, codingAgent, provider, selectedModel, models)
	const selectedFastMode =
		fastModeCapability.supported && codingAgent && provider && selectedModel
			? (fastMode ?? launchFastModeOf(settings, codingAgent, provider, selectedModel, models) ?? false)
			: (fastMode ?? false)

	return {
		filteredModels,
		selectedModel,
		selectedModelLabel,
		effortCapability,
		fastModeCapability,
		selectedEffort,
		selectedFastMode,
	}
}

const agentSettingsSection = (h: H, model: ModelState) => {
	const { values, settings, store } = model
	const isSubmitting = store.submitState.isSubmitting
	const { workflow, codingAgent } = values

	const showAgentConfig =
		workflow === 'rpi' || workflow === 'outline_only' || workflow === 'prd_tdd' || workflow === 'oneshot'
	if (!showAgentConfig) {
		return false
	}

	const {
		filteredModels,
		selectedModel,
		selectedModelLabel,
		effortCapability,
		fastModeCapability,
		selectedEffort,
		selectedFastMode,
	} = agentSelectionOf(model)

	const agentItems = (
		settings.useFoldCodingAgent
			? AGENT_OPTIONS.map((option) => (option.value === 'codelayer' ? { value: 'fold' as const } : option))
			: AGENT_OPTIONS
	).map((option) => ({ value: option.value, label: AGENT_LABELS[option.value] }))

	return MobileSection(h, {
		title: 'Agent',
		eyebrow: 'Model and launch settings',
		children: [
			Select(h, {
				key: 'agent',
				props: { items: agentItems, value: codingAgent, disabled: isSubmitting },
				onEmit: {
					RequestedOpen: () => undefined,
					RequestedClose: () => undefined,
					Picked: ({ value }) => Message.PickedCodingAgent({ value }),
				},
				view: (select) =>
					Field(h).children(
						FieldLabel(h).children('Coding Agent'),
						// The field's `[&>*]:w-full` would stretch the popup drawn in place to the viewport; Radix portalled it out of the field.
						SelectContent(h, select, {
							children: agentItems.map((item) =>
								SelectItem(h, select, { value: item.value, children: [item.label] }),
							),
						}).class('!w-auto'),
						SelectTrigger(h, select, {
							class: 'h-11 border-0 bg-accent/10 text-base',
							children: [SelectValue(h, select)],
						}),
					),
			}),

			h.div.class('grid grid-cols-1 gap-3').children(
				Button(h, {
					type: 'button',
					variant: 'ghost',
					class: 'h-12 justify-between rounded-none border-0 bg-accent/10 px-3 text-left active:bg-accent/20',
				})
					.key('model-button')
					.disabled(isSubmitting)
					.on('click', Message.ClickedModelButton())
					.children(
						h.span
							.class('min-w-0')
							.children(
								h.span
									.class('block text-xs uppercase tracking-[0.14em] text-muted-foreground')
									.children('Model'),
								h.span.class('block truncate text-sm font-medium').children(selectedModelLabel),
							),
						Icon(h, 'ChevronUp', ChevronUp, { class: 'size-4 shrink-0 text-muted-foreground' }),
					),

				effortCapability.supported &&
					Button(h, {
						type: 'button',
						variant: 'ghost',
						class: 'h-12 justify-between rounded-none border-0 bg-accent/10 px-3 text-left active:bg-accent/20',
					})
						.key('effort-button')
						.disabled(isSubmitting)
						.on('click', Message.ClickedEffortButton())
						.children(
							h.span.children(
								h.span
									.class('block text-xs uppercase tracking-[0.14em] text-muted-foreground')
									.children('Effort'),
								h.span.class('block text-sm font-medium uppercase').children(selectedEffort),
							),
							Icon(h, 'ChevronUp', ChevronUp, { class: 'size-4 text-muted-foreground' }),
						),
			),

			fastModeCapability.supported &&
				h.div.class('flex items-center justify-between gap-3 rounded-none bg-accent/10 px-3 py-2').children(
					h.div
						.class('min-w-0')
						.children(
							h.div
								.class('flex items-center gap-1.5 text-sm font-medium')
								.children(
									Icon(h, 'Zap', Zap, { class: 'size-3.5 text-[var(--terminal-warning)]' }),
									' Fast Mode',
								),
							h.p
								.class('text-xs leading-4 text-muted-foreground')
								.children('Skip permission prompts when the model supports it.'),
						),
					FastModeToggle(h, {
						props: { enabled: selectedFastMode, disabled: isSubmitting, className: 'h-9 shrink-0 px-3' },
						onEmit: { Toggled: ({ next }) => Message.ToggledFastMode({ next }) },
					}),
				),

			MobileModelSelector(h, {
				props: {
					open: model.modelSheetOpen,
					value: selectedModel,
					options: filteredModels.map((option) => ({ value: option.value, label: option.label })),
				},
				onEmit: {
					Picked: ({ value }) => Message.PickedModelSheetModel({ value }),
					RequestedClose: () => Message.RequestedCloseModelSheet(),
				},
			}),
			effortCapability.supported &&
				MobileEffortSelector(h, {
					props: {
						open: model.effortSheetOpen,
						value: selectedEffort ?? null,
						levels: effortCapability.levels,
					},
					onEmit: {
						Picked: ({ value }) => Message.PickedEffortSheetLevel({ value }),
						RequestedClose: () => Message.RequestedCloseEffortSheet(),
					},
				}),
		],
	})
}

const submitStatusSection = (h: H, model: ModelState) => {
	const { submitState } = model.store
	const { isSubmitting, operations } = submitState
	if (!isSubmitting && operations.length === 0) {
		return false
	}
	const showSkipToTask = !!submitState.createdTaskId && submitState.isSubmitting

	const errorOperation = operations.find((op) => op.status === 'error')
	const activeOperation =
		operations.find((op) => op.status === 'running') ?? operations.find((op) => op.status === 'pending')
	const completedCount = operations.filter((op) => op.status === 'success' || op.status === 'skipped').length
	const totalCount = operations.length
	const statusText = activeOperation
		? totalCount > 0
			? `${activeOperation.name} (${completedCount}/${totalCount})`
			: activeOperation.name
		: 'Preparing task setup...'
	const isCreateTaskError = errorOperation?.id === 'create-task'

	return h.div.class('bg-accent/5 px-4 py-3').children(
		errorOperation
			? h.div.class('space-y-3').children(
					h.div.class('space-y-1').children(
						h.p.class('text-sm font-medium text-destructive').children('Task setup needs attention'),
						h.p
							.class('text-xs leading-5 text-muted-foreground')
							.children(errorOperation.errorMessage ?? `${errorOperation.name} failed.`),
						errorOperation.resolutionHint &&
							h.p.class('text-xs leading-5 text-destructive').children(
								errorOperation.resolutionHint.text,
								' ',
								h.button
									.attr('type', 'button')
									.class('underline')
									.on(
										'click',
										Message.ClickedResolutionHint({ url: errorOperation.resolutionHint.url }),
									)
									.children(errorOperation.resolutionHint.anchorText),
							),
					),
					h.div.class('flex flex-wrap gap-2').children(
						Button(h, {
							type: 'button',
							variant: 'ghost',
							size: 'sm',
							class: 'h-8 rounded-none border-0 bg-accent/10 text-xs active:bg-accent/20',
						})
							.key('retry')
							.on(
								'click',
								isCreateTaskError ? Message.ClickedRetryCreateTask() : Message.ClickedRetryOperation(),
							)
							.children('Retry'),
						Button(h, {
							type: 'button',
							variant: 'ghost',
							size: 'sm',
							class: 'h-8 rounded-none border-0 bg-accent/10 text-xs active:bg-accent/20',
						})
							.key('skip')
							.on('click', Message.ClickedSkipOperation())
							.children('Skip'),
						showSkipToTask &&
							Button(h, {
								type: 'button',
								variant: 'link',
								size: 'sm',
								class: 'h-8 rounded-none px-0 text-xs text-muted-foreground',
							})
								.key('skip-to-task')
								.on('click', Message.ClickedSkipToTask())
								.children('Skip to Task ->'),
					),
				)
			: h.div
					.class('flex items-center gap-3')
					.children(
						h.div
							.class('flex size-9 shrink-0 items-center justify-center bg-accent/10')
							.children(
								Icon(h, 'Loader2', Loader2, { class: 'size-4 animate-spin text-muted-foreground' }),
							),
						h.div
							.class('min-w-0 space-y-0.5')
							.children(
								h.p.class('text-sm font-medium').children('Creating task'),
								h.p.class('truncate text-xs text-muted-foreground').children(statusText),
							),
					),
	)
}

const submitFooter = (h: H, model: ModelState, derived: Derived) => {
	const { values, host, store } = model
	const { isSubmitting } = store.submitState
	const hostAvailable = host.hasHosts
	const submitDisabled =
		!derived.displayName?.trim() ||
		!values.directory?.trim() ||
		!host.hostId ||
		isSubmitting ||
		derived.linearLookupBlocked

	return h.div.class('shrink-0 bg-background px-4 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-3').children(
		!hostAvailable &&
			h.div
				.class(
					'mb-3 flex items-center justify-between gap-3 rounded-none bg-destructive/10 px-3 py-2 text-sm text-destructive',
				)
				.children(
					h.span.children('No daemon host available.'),
					derived.canLaunch &&
						LaunchDaemonEntryPoint(h, { variant: 'link' }).on(
							'click',
							Message.ClickedLaunchDaemonEntryPoint(),
						),
				),
		h.div.class('grid grid-cols-[1fr_1.4fr] gap-2').children(
			Button(h, { type: 'button', variant: 'secondary', class: 'h-11 rounded-none' })
				.key('cancel')
				.disabled(isSubmitting)
				.on('click', Message.RequestedBack())
				.children('Cancel'),
			Button(h, { type: 'button', class: 'h-11 rounded-none' })
				.key('submit')
				.disabled(submitDisabled)
				.on('click', Message.RequestedSubmit())
				.children(isSubmitting ? 'Creating...' : 'Create Task'),
		),
	)
}

export const WiredMobileNewTaskPage = Html.component({
	name: 'WiredMobileNewTaskPage',
	props: NewTaskFormV2WiredProps,
	model: Model,
	message: Message,
}).make({
	init: ($) =>
		$.set(initialModel($.props)).run(EnsureLastUsedHostId.make()).run(EnsureRememberedRepositoryKey.make()),
	update: {
		ChangedFormValues: ($, { values }) => settle($, { values }),
		ChangedStore: ($, { store }) => settle($, { store }),
		ChangedSettings: ($, { settings }) => $.evolve({ settings }),
		ChangedTaskSettings: ($, { taskSettings }) => $.evolve({ taskSettings }),
		ChangedFastModeAcknowledged: ($, { acknowledged }) => $.evolve({ fastModeAcknowledged: acknowledged }),
		ChangedAuth: ($, { auth }) => $.evolve({ auth }),
		ChangedAdmin: ($, { isAdmin }) => $.evolve({ isAdmin }),
		ChangedUserInfo: ($, { userInfo }) => $.evolve({ userInfo }),
		ChangedEffectiveHost: ($, { host }) => $.evolve({ host }),
		ChangedHostAliases: ($, { aliases }) => $.evolve({ aliases }),
		ChangedRecentDirectories: ($, { read }) => $.evolve({ recentRead: read }),
		ChangedModels: ($, { models }) => $.evolve({ models }),
		ChangedSetupHost: ($, { host }) => $.evolve({ setupHost: host }),
		ChangedVerifiedClaudePath: ($, { path }) => $.evolve({ verifiedClaudePath: path }),
		ChangedTargetHostOnline: ($, { isOnline }) => $.evolve({ isTargetHostOnline: isOnline }),
		ExpiredHostWait: ($) => $.evolve({ launchDaemon: expireHostWait }),
		// A new target host has no row yet, as the hook's query for a new identity had none.
		AppliedLaunchDaemonEvent: ($, { event }) =>
			$.evolve({
				launchDaemon: (state) => applyLaunchEvent(state, event),
				isTargetHostOnline: (isOnline) => (LaunchDaemonEvent.$is('Launched')(event) ? false : isOnline),
			}),
		DebouncedTicketId: ($, { value }) => $.evolve({ debouncedTicketId: value }),
		DebouncedJiraTicketId: ($, { value }) => $.evolve({ debouncedJiraTicketId: value }),
		DebouncedDescription: ($, { value }) => $.evolve({ debouncedDescription: value }),
		ChangedTicketFetch: ($, { ticket }) => settle($, { ticketFetch: ticket }),
		ChangedTitleGeneration: ($, { title }) => settle($, { title }),
		ChangedGitHubConnections: ($, { result }) => settle($, { githubConnections: result }),
		ChangedGitHubRepositories: ($, { results }) => settle($, { githubRepositoryResults: results }),
		ChangedGitHubPreview: ($, { result }) => settle($, { githubPreview: result }),
		DebouncedGitHubIssueInput: ($, { value }) => $.evolve({ debouncedGitHubIssueInput: value }),
		ChangedRememberedRepositoryKey: ($, { key }) => settle($, { rememberedRepositoryKey: key }),
		ChangedCreatedTask: ($, { exists }) => settle($, { createdTaskExists: exists }),
		ClickedIssueSource: ($, { value }) =>
			$.evolve(withValues($, { issueSource: value })).run(
				ChangeIssueSource.make({
					form: $.model.form,
					hostId: $.model.host.hostId,
					directory: $.model.values.directory,
					value,
				}),
			),
		UpdatedTicketDescription: ($, { value }) =>
			$.evolve(withValues($, { ticketDescription: value })).run(
				SetTicketDescription.make({ form: $.model.form, value }),
			),
		UpdatedTicketId: ($, { value }) =>
			$.evolve(withValues($, { ticketId: value })).run(SetTicketId.make({ form: $.model.form, value })),
		RequestedOpenSettings: ($) => $.evolve({}).run(OpenOrgSettings.make()),
		ClickedResolutionHint: ($, { url }) => $.evolve({}).run(OpenResolutionHint.make({ url })),
		PickedGitHubRepository: ($, { repository }) => {
			const key = repositoryKeyOf(repository)
			return $.evolve({ selectedRepositoryKey: key }).run(RememberRepositoryKey.make({ key }))
		},
		UpdatedGitHubIssueInput: ($, { value }) => {
			const change = changeGitHubIssueInput(value, derive($.model, $.props).github.selectableRepositories)
			if (change.repository === null) {
				return $.evolve(withValues($, { ticketId: change.issueInput })).run(
					SetTicketId.make({ form: $.model.form, value: change.issueInput }),
				)
			}
			const key = repositoryKeyOf(change.repository)
			return $.evolve({ ...withValues($, { ticketId: change.issueInput }), selectedRepositoryKey: key })
				.run(RememberRepositoryKey.make({ key }))
				.run(SetTicketId.make({ form: $.model.form, value: change.issueInput }))
		},
		UpdatedName: ($, { value }) =>
			$.evolve({
				...withValues($, { name: value }),
				store: { ...$.model.store, nameManuallyEdited: true },
			}).run(SetName.make({ form: $.model.form, value })),
		UpdatedSlug: ($, { value }) =>
			$.evolve({
				...withValues($, { slug: value }),
				store: { ...$.model.store, slugManuallyEdited: true },
			}).run(SetSlug.make({ form: $.model.form, value })),
		ClickedHostButton: ($) => $.evolve({ hostSheetOpen: true }),
		PickedHostSheetHost: ($, { hostId }) => $.evolve({}).run(ChangeHost.make({ form: $.model.form, hostId })),
		RequestedCloseHostSheet: ($) => $.evolve({ hostSheetOpen: false }),
		UpdatedDirectory: ($, { value }) =>
			$.evolve(withValues($, { directory: value })).run(SetDirectory.make({ form: $.model.form, value })),
		BlurredDirectory: ($) =>
			$.evolve({}).run(ApplyAxisPreferences.make({ form: $.model.form, hostId: $.model.host.hostId })),
		ClickedRecentDirectory: ($, { value }) =>
			$.evolve(withValues($, { directory: value })).run(SetDirectory.make({ form: $.model.form, value })),
		ToggledSetAsDefault: ($, { checked }) => $.evolve({ setAsDefault: checked }),
		ClickedWorkflow: ($, { value }) =>
			$.evolve(withValues($, { workflow: value })).run(
				ChangeWorkflow.make({
					form: $.model.form,
					hostId: $.model.host.hostId,
					directory: $.model.values.directory,
					value,
				}),
			),
		ToggledAutoAdvanceQuestions: ($, { checked }) =>
			$.evolve({}).run(SetTaskSetting.make({ kind: 'questions', checked })),
		ToggledAutoAdvanceStructureOutline: ($, { checked }) =>
			$.evolve({}).run(SetTaskSetting.make({ kind: 'structure-outline', checked })),
		ToggledAutoAdvanceImplementation: ($, { checked }) =>
			$.evolve({}).run(SetTaskSetting.make({ kind: 'implementation', checked })),
		ToggledSendArtifactUpdates: ($, { checked }) =>
			$.evolve({}).run(SetTaskSetting.make({ kind: 'slack', checked })),
		ClickedWorkspaceTiming: ($, { value }) =>
			$.evolve({}).run(
				ChangeWorkspaceTiming.make({
					form: $.model.form,
					hostId: $.model.host.hostId,
					directory: $.model.values.directory,
					value,
				}),
			),
		PickedCodingAgent: ($, { value }) =>
			value === 'claude' || value === 'codelayer' || value === 'fold'
				? $.evolve({}).run(
						ChangeCodingAgent.make({
							form: $.model.form,
							settings: $.model.settings,
							models: $.model.models,
							next: value,
							setupHost: $.model.setupHost,
						}),
					)
				: $.model,
		ClickedModelButton: ($) => $.evolve({ modelSheetOpen: true }),
		PickedModelSheetModel: ($, { value }) =>
			$.evolve({}).run(
				ChangeModel.make({ form: $.model.form, settings: $.model.settings, models: $.model.models, value }),
			),
		RequestedCloseModelSheet: ($) => $.evolve({ modelSheetOpen: false }),
		ClickedEffortButton: ($) => $.evolve({ effortSheetOpen: true }),
		PickedEffortSheetLevel: ($, { value }) => $.evolve({}).run(ChangeEffort.make({ form: $.model.form, value })),
		RequestedCloseEffortSheet: ($) => $.evolve({ effortSheetOpen: false }),
		ToggledFastMode: ($, { next }) =>
			decideFastModeToggle($.model.fastModeAcknowledged, next) === 'warn'
				? $.evolve({ pendingEnableFastMode: true })
				: $.evolve({}).run(CommitFastMode.make({ form: $.model.form, next })),
		RequestedOpenChangeFastModeWarning: ($, { open }) => $.evolve({ pendingEnableFastMode: open }),
		ConfirmedFastModeWarning: ($, { dontAskAgain }) =>
			$.evolve({ pendingEnableFastMode: false }).run(ConfirmFastMode.make({ form: $.model.form, dontAskAgain })),
		RequestedSubmit: ($) =>
			$.evolve({}).run(SubmitForm.make({ context: submitContextOf($.model, derive($.model, $.props), $.props) })),
		RequestedBack: ($) => $.evolve({}).run(GoBack.make()),
		ClickedRetryCreateTask: ($) =>
			$.evolve({}).run(ResolveUserAction.make({ kind: 'retry-create-task', mailbox: $.model.mailbox })),
		ClickedRetryOperation: ($) =>
			$.evolve({}).run(ResolveUserAction.make({ kind: 'retry-operation', mailbox: $.model.mailbox })),
		ClickedSkipOperation: ($) =>
			$.evolve({}).run(ResolveUserAction.make({ kind: 'skip-operation', mailbox: $.model.mailbox })),
		ClickedSkipToTask: ($) =>
			$.evolve({}).run(ResolveUserAction.make({ kind: 'skip-to-task', mailbox: $.model.mailbox })),
		ClickedLaunchDaemonEntryPoint: ($) => $.evolve({}).run(WriteLaunchModalOpen.make({ open: true })),
		RequestedOpenChangeLaunchModal: ($, { open }) =>
			open
				? $.evolve({}).run(WriteLaunchModalOpen.make({ open }))
				: $.evolve({ launchDaemon: createInitialLaunchDaemonState() }).run(WriteLaunchModalOpen.make({ open })),
		RequestedResetLaunchDaemon: ($) => $.evolve({ launchDaemon: createInitialLaunchDaemonState() }),
		RequestedLaunchDaemon: ($) => {
			const { model } = $
			if (!derive(model, $.props).canLaunch) {
				return model
			}
			return $.evolve({ launchDaemon: beginLaunch(model.launchDaemon) }).run(
				LaunchLocalDaemon.make({
					syncMode: model.settings.syncForceMode,
					userId: model.auth.userId,
					organizationId: model.auth.organizationId,
					verifiedClaudePath: model.verifiedClaudePath,
				}),
			)
		},
		RequestedSaveDraftDialogSave: ($) =>
			$.evolve({}).run(
				SaveDraftFromDialog.make({
					context: blockerInputOf($.model, derive($.model, $.props), $.props),
					mailbox: $.model.mailbox,
				}),
			),
		RequestedSaveDraftDialogDiscard: ($) =>
			$.evolve({}).run(DiscardDraftFromDialog.make({ mailbox: $.model.mailbox })),
		RequestedCloseSaveDraftDialog: ($) => $.evolve({}).run(CloseSaveDraftDialog.make({ mailbox: $.model.mailbox })),
	},
	subscriptions: ({ props, model }) => {
		const { values, store } = model
		const ticketFetchMode =
			values.issueSource === 'linear' ? 'linear' : values.issueSource === 'jira' ? 'jira' : 'freeform'
		const derived = derive(model, props)
		const { github } = derived
		const githubEnabled = values.issueSource === 'github' && model.settings.githubConfigured
		const usableConnections =
			model.githubConnections === null ? [] : usableGitHubConnections(model.githubConnections)
		const previewRequest = githubIssuePreviewRequest({
			enabled: githubEnabled,
			selectedRepository: github.selectedRepository,
			debouncedIssueInput: model.debouncedGitHubIssueInput,
		})
		const inlineSource = values.issueSource === 'inline'
		return [
			Subscription.make('form-registration', registerForm(model.form, props)),
			Subscription.make(
				'form-values',
				formValuesStream(model.form).pipe(Stream.map((next) => Message.ChangedFormValues({ values: next }))),
			),
			Subscription.make(
				'store',
				zustandStream(useNewTaskFormStore, readStore).pipe(
					Stream.changesWith(sameStore),
					Stream.map((next) => Message.ChangedStore({ store: next })),
				),
			),
			Subscription.make(
				'settings',
				zustandStream(useSettingsStore, settingsOf).pipe(
					Stream.changesWith(sameSettings),
					Stream.map((settings) => Message.ChangedSettings({ settings })),
				),
			),
			Subscription.make(
				'task-settings',
				zustandStream(useTaskSettingsStore, taskSettingsOf).pipe(
					Stream.changesWith(sameTaskSettings),
					Stream.map((taskSettings) => Message.ChangedTaskSettings({ taskSettings })),
				),
			),
			Subscription.make(
				'fast-mode-acknowledged',
				fastModeWarningAcknowledgedStream().pipe(
					Stream.map((acknowledged) => Message.ChangedFastModeAcknowledged({ acknowledged })),
				),
			),
			Subscription.make(
				'auth',
				bridgeStream(AuthBridge).pipe(
					Stream.map(authOf),
					Stream.changesWith(
						(left, right) => left.userId === right.userId && left.organizationId === right.organizationId,
					),
					Stream.map((auth) => Message.ChangedAuth({ auth })),
				),
			),
			Subscription.make(
				'is-admin',
				browserAuthStream().pipe(
					Stream.map(isAdminOf),
					Stream.changes,
					Stream.map((isAdmin) => Message.ChangedAdmin({ isAdmin })),
				),
			),
			Subscription.make(
				'user-info',
				userInfoStream().pipe(Stream.map((userInfo) => Message.ChangedUserInfo({ userInfo }))),
			),
			Subscription.make(
				'effective-host',
				effectiveHostStream().pipe(Stream.map((host) => Message.ChangedEffectiveHost({ host }))),
			),
			Subscription.make(
				'host-aliases',
				hostAliasesStream().pipe(Stream.map((result) => Message.ChangedHostAliases({ aliases: result.data }))),
			),
			Subscription.make('recent-directories', [model.host.hostId, model.auth.userId], ([hostId, userId]) =>
				recentDirectoriesStream(hostId, userId).pipe(
					Stream.map((read) => Message.ChangedRecentDirectories({ read })),
				),
			),
			Subscription.make('models', [model.host.hostId], ([hostId]) =>
				hostModelRegistryStream(hostId).pipe(Stream.map((models) => Message.ChangedModels({ models }))),
			),
			Subscription.make(
				'codelayer-setup-host',
				codelayerSetupHostStream().pipe(Stream.map((host) => Message.ChangedSetupHost({ host }))),
			),
			Subscription.make(
				'verified-claude-path',
				verifiedClaudePathStream().pipe(Stream.map((path) => Message.ChangedVerifiedClaudePath({ path }))),
			),
			Subscription.make(
				'target-host-online',
				[model.launchDaemon.targetHostId, model.userInfo.dbOrganizationId ?? null, model.auth.userId],
				([targetHostId, dbOrganizationId, userId]) =>
					isHostOnlineStream(
						hostOnlineIdentity({ targetHostId, dbOrganizationId: dbOrganizationId ?? undefined, userId }),
					).pipe(Stream.map((online) => Message.ChangedTargetHostOnline({ isOnline: online.isOnline }))),
			),
			model.launchDaemon.status === 'waiting-for-host' &&
				Subscription.make('host-wait', [model.launchDaemon.targetHostId], () =>
					hostWaitExpiryStream().pipe(Stream.map(() => Message.ExpiredHostWait())),
				),
			Subscription.make('debounced-ticket-id', [values.ticketId], ([value]) =>
				Stream.fromEffect(Effect.sleep(DEBOUNCE).pipe(Effect.as(value))).pipe(
					Stream.map((debounced) => Message.DebouncedTicketId({ value: debounced })),
				),
			),
			Subscription.make(
				'debounced-jira-ticket-id',
				[ticketFetchMode === 'jira' ? values.ticketId : ''],
				([value]) =>
					Stream.fromEffect(Effect.sleep(DEBOUNCE).pipe(Effect.as(value))).pipe(
						Stream.map((debounced) => Message.DebouncedJiraTicketId({ value: debounced })),
					),
			),
			Subscription.make('debounced-description', [values.ticketDescription.trim()], ([value]) =>
				Stream.fromEffect(Effect.sleep(TITLE_GENERATION_DEBOUNCE_MS).pipe(Effect.as(value))).pipe(
					Stream.map((debounced) => Message.DebouncedDescription({ value: debounced })),
				),
			),
			Subscription.make(
				'ticket-auto-fetch',
				[ticketFetchMode, model.debouncedTicketId, model.debouncedJiraTicketId],
				([watchedMode, debouncedTicketId, debouncedJiraTicketId]) =>
					ticketAutoFetchStream({ watchedMode, debouncedTicketId, debouncedJiraTicketId }).pipe(
						Stream.map((ticket) => Message.ChangedTicketFetch({ ticket })),
					),
			),
			Subscription.make(
				'title-auto-generate',
				[
					inlineSource ? 'structured' : 'freeform',
					inlineSource ? model.debouncedDescription : '',
					store.nameManuallyEdited,
				],
				([watchedMode, debouncedDescription, nameManuallyEdited]) =>
					titleAutoGenerateStream({ watchedMode, debouncedDescription, nameManuallyEdited }).pipe(
						Stream.map((title) => Message.ChangedTitleGeneration({ title })),
					),
			),
			Subscription.make('github-connections', [githubEnabled], ([enabled]) =>
				githubConnectionsStream(enabled).pipe(
					Stream.map((result) => Message.ChangedGitHubConnections({ result })),
				),
			),
			Subscription.make(
				'github-repositories',
				[githubConnectionIds(usableConnections), githubEnabled],
				([connectionIds, enabled]) =>
					githubRepositoriesStream(connectionIds, enabled).pipe(
						Stream.map((results) => Message.ChangedGitHubRepositories({ results })),
					),
			),
			Subscription.make(
				'github-preview',
				[
					previewRequest.enabled,
					previewRequest.connectionId,
					previewRequest.repositoryId,
					previewRequest.issueInput,
				],
				([enabled, connectionId, repositoryId, issueInput]) =>
					githubIssuePreviewStream({ enabled, connectionId, repositoryId, issueInput }).pipe(
						Stream.map((result) => Message.ChangedGitHubPreview({ result })),
					),
			),
			Subscription.make('debounced-github-issue-input', [values.ticketId], ([issueInput]) =>
				debouncedIssueInputStream(issueInput).pipe(
					Stream.map((value) => Message.DebouncedGitHubIssueInput({ value })),
				),
			),
			Subscription.make(
				'remembered-repository-key',
				rememberedRepositoryKeyStream().pipe(
					Stream.map((key) => Message.ChangedRememberedRepositoryKey({ key })),
				),
			),
			Subscription.make('created-task', [store.submitState.createdTaskId], ([taskId]) =>
				syncLiveQueryStream((q, sync) =>
					taskId === null
						? undefined
						: q.from({ tasks: sync.tasksCollection }).where(({ tasks }) => eq(tasks.id, taskId)),
				).pipe(Stream.map((read) => Message.ChangedCreatedTask({ exists: (read.data?.length ?? 0) > 0 }))),
			),
			store.saveDraftDialogOpen &&
				Subscription.make(
					'scope-save-draft-dialog',
					hotkeyScopeStream({
						scope: HOTKEY_SCOPES.SAVE_DRAFT_DIALOG,
						rootScopeDisabled: true,
						componentName: 'MobileSaveDraftDialog',
					}),
				),
			!store.submitState.isSubmitting &&
				Subscription.make(
					'draft-blocker',
					[
						props.draftId ?? null,
						derived.displaySlug,
						model.userInfo.userId ?? null,
						model.userInfo.dbOrganizationId ?? null,
						github.selectedRepository?.connectionId ?? null,
						github.selectedRepository?.repositoryId ?? null,
						github.selectedRepository?.fullName ?? null,
					],
					() => draftBlockerStream(blockerInputOf(model, derived, props)),
				),
		]
	},
	view: (h, model) => {
		const { props } = h
		const { store } = model
		const derived = derive(model, props)
		const keyParts = [props.initialName ?? '', props.initialSlug ?? ''].filter(Boolean)
		const formKey = keyParts.length > 0 ? keyParts.join('-') : 'mobile-new'

		return MobileAppLayout(h, {
			slots: {
				children: [
					MobileBreadcrumb(h, {
						props: {
							title: props.draftId ? 'Edit Task Draft' : 'New Task',
							showBackButton: true,
							hasRightElement: true,
						},
						onEmit: { RequestedBack: () => Message.RequestedBack() },
						slots: {
							rightElement: [
								h.div
									.class('flex size-9 items-center justify-center text-muted-foreground')
									.children(Icon(h, 'Smartphone', Smartphone, { class: 'size-4' })),
							],
						},
					}),

					h.div.class('flex-1 overflow-y-auto overscroll-contain').children(
						h.form
							.key(formKey)
							.attr('id', 'mobile-new-task-form')
							.class('space-y-3 p-3 pb-6')
							.on('submit', Message.RequestedSubmit(), { preventDefault: true })
							.children(
								issueSourceSection(h, model, derived),
								nameSlugSection(h, model, derived),
								hostDirectorySection(h, model),
								workflowSection(h, model),
								worktreeTimingSection(h, model),
								agentSettingsSection(h, model),
								submitStatusSection(h, model),
							),
					),

					submitFooter(h, model, derived),

					LaunchDaemonModal(h, {
						props: {
							open: store.launchModalOpen,
							state: derived.launchState,
							canLaunch: derived.canLaunch,
							isRunning: derived.isRunning,
						},
						onEmit: {
							ChangedOpen: ({ open }) => Message.RequestedOpenChangeLaunchModal({ open }),
							Launched: () => Message.RequestedLaunchDaemon(),
							Reset: () => Message.RequestedResetLaunchDaemon(),
						},
					}),

					FastModeWarningDialog(h, {
						props: { open: model.pendingEnableFastMode },
						onEmit: {
							RequestedOpenChange: ({ open }) => Message.RequestedOpenChangeFastModeWarning({ open }),
							Confirmed: ({ dontAskAgain }) => Message.ConfirmedFastModeWarning({ dontAskAgain }),
						},
					}),

					SaveDraftDialog(h, {
						props: { open: store.saveDraftDialogOpen, hotkeyScope: HOTKEY_SCOPES.SAVE_DRAFT_DIALOG },
						onEmit: {
							RequestedSave: () => Message.RequestedSaveDraftDialogSave(),
							RequestedDiscard: () => Message.RequestedSaveDraftDialogDiscard(),
							RequestedClose: () => Message.RequestedCloseSaveDraftDialog(),
						},
					}),
				],
			},
		})
	},
})
