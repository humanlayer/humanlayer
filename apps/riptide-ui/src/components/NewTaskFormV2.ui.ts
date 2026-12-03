/**
 * NewTaskFormV2.ui.ts
 *
 * The wired new task form. It owns the react-hook-form instance (`createFormControl`, the same core `useForm` runs),
 * registers it in `useNewTaskFormStore` for the ported sections, and does what the React component did around them:
 * host and directory axis preferences, ticket and title derivation, draft saving and the navigation blocker, the
 * submit pipeline, the hotkeys and the three dialogs.
 *
 * Draw it as `NewTaskFormV2Wired(h, { props: { initialName?, initialSlug?, initialWorkflow?, draftId?, existingDraft?,
 * createdWithExperimentFlags? } })`. It has no events. React drew a fragment at the root: this draws a `contents` box.
 * The form lays its sections out with `flex flex-col gap-6` where React had `space-y-6`: each section draws a
 * `contents` box, which `space-y-*` margins skip and a flex gap does not.
 *
 * The submit pipeline waits on the user (retry, skip, the large workspace dialog, the draft dialog) through a mailbox
 * object held in the Model, as React held those resolvers in refs.
 */
import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema'
import type { CreatedWithExperimentFlags } from '@humanlayer/riptide-api-contract/api/tasks/experiment-flags'
import type { WorkspaceSetupState, WorkspaceSpec, WorkspaceState } from '@humanlayer/schemas/effect/workspace'
import { SaveDraftDialog } from '@humanlayer/ui/components/save-draft-dialog.ui'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { heldStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { eq } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'
import { createFormControl, type UseFormReturn } from 'react-hook-form'
import { toast } from 'sonner'
import { uuidv7 } from 'uuidv7'

import { createSessionActions } from '@/actions/sessions'
import { createTaskActions } from '@/actions/tasks'
import { FastModeWarningDialog } from '@/components/FastModeWarningDialog.ui'
import type { GitHubRepositoryOption } from '@/components/GitHubRepositoryPicker.ui'
import { AgentConfigSection } from '@/components/new-task-form-v2/sections/AgentConfigSection.ui'
import { FormActionsSection } from '@/components/new-task-form-v2/sections/FormActionsSection.ui'
import { HostDirectorySection } from '@/components/new-task-form-v2/sections/HostDirectorySection.ui'
import { IssueSourceSection } from '@/components/new-task-form-v2/sections/IssueSourceSection.ui'
import { LargeWorkspaceConfirmDialog } from '@/components/new-task-form-v2/sections/LargeWorkspaceConfirmDialog.ui'
import { NameSlugSection } from '@/components/new-task-form-v2/sections/NameSlugSection.ui'
import {
	type IssueSource,
	normalizeSelectableWorkflow,
	type WorkspaceTiming,
} from '@/components/new-task-form-v2/sections/shared'
import { workflowUsesRpiArtifactPipeline } from '@/components/new-task-form-v2/sections/workflow-artifacts'
import { WorkflowSection } from '@/components/new-task-form-v2/sections/WorkflowSection.ui'
import { WorkflowSidebarSection } from '@/components/new-task-form-v2/sections/WorkflowSidebarSection.ui'
import { WorkspaceSetupSection } from '@/components/new-task-form-v2/sections/WorkspaceSetupSection.ui'
import type { ExistingTaskDraft, NewTaskFormV2Input } from '@/components/NewTaskFormV2.shared'
import { NewTaskFormV2Schema } from '@/components/NewTaskFormV2.shared'
import type { OperationStatus } from '@/components/OperationStatusRow.ui'
import { AuthBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { readApi } from '@/effect-ui/query.ui'
import { readRouter } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { useNewTaskFormStore } from '@/hooks/stores/newTaskFormStore'
import type { SubmitAction, SubmitOperation } from '@/hooks/stores/newTaskFormStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { useTaskSettingsStore } from '@/hooks/stores/taskSettingsStore'
import { useWorkspacePreferencesStore } from '@/hooks/stores/workspacePreferencesStore'
import { effectiveHostStream, type UseEffectiveHostResult } from '@/hooks/use-effective-host.ui'
import { homeDirectoryStream } from '@/hooks/use-home-directory.ui'
import {
	LOADING_STATE,
	primaryLocalPathStream,
	repoSelectionOf,
	storedRepoExclusionsStream,
	workspaceConfigLoadStateStream,
} from '@/hooks/use-workspace-config-state.ui'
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
	githubConfiguredStream,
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
import { readWorkspaceConfig } from '@/integrations/desktop/workspace-config'
import { captureException } from '@/integrations/sentry/sentry'
import {
	getCodelayerProviderForLaunch,
	getDefaultLaunchConfiguration,
	getDefaultSessionEffort,
	getDefaultSessionFastMode,
	getFirstSessionParams,
} from '@/lib/auto-advance'
import {
	buildFinishedWorkspaceSetupState,
	buildInlineTicketContent,
	buildWorkspaceState,
	getWorkspaceNowExecutionMode,
	isAtomicTaskCreateVisible,
	normalizePathToHome,
	prepareWorkspaceNowTaskCreation,
	runWorkspaceNowPipeline,
	type WorkspaceNowUserAction,
} from '@/lib/new-task-form-helpers'
import { resolveNewCodexBackend, resolveNewSessionFastMode } from '@/lib/resolve-new-codex-backend'
import {
	getRejectedTaskCreationError,
	getTaskCreationError,
	isTaskPersistenceUncertain,
} from '@/lib/task-creation-error'
import { generatePrefixedTaskSlug, generateTaskSlug } from '@/lib/task-slug'
import type { DirectoryAxisPreferences, RepoExclusions } from '@/lib/task-workspace-preferences'
import type { TicketLookupError } from '@/lib/ticket-lookup-error'
import { isElectron, isTauri } from '@/lib/utils'
import {
	checkWorkspaceNowEligibility,
	readWorkspaceConfigLoadState,
	type WorkspaceConfigLoadState,
	type WorkspaceNowExecutionMode,
} from '@/lib/workspace-config'
import type { EffectiveWorkspaceConfig } from '@/lib/workspace-config-schema'
import { applyPrimaryRepoSelection, needsLargeWorkspaceConfirmation, parentDirectory } from '@/lib/workspace-setup'

type Form = UseFormReturn<NewTaskFormV2Input>
type TicketFetch = ReturnType<typeof deriveTicketAutoFetch>
type StoreState = ReturnType<typeof useNewTaskFormStore.getState>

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
const ExecutionModeSchema = Schema.Literals(['daemon', 'form'])

export const NewTaskFormV2WiredProps = Schema.Struct({
	initialName: Schema.optional(Schema.String),
	initialSlug: Schema.optional(Schema.String),
	initialWorkflow: Schema.optional(WorkflowSchema),
	draftId: Schema.optional(Schema.String),
	existingDraft: Schema.optional(opaque<ExistingTaskDraft>()),
	createdWithExperimentFlags: Schema.optional(opaque<CreatedWithExperimentFlags>()),
})
type Props = typeof NewTaskFormV2WiredProps.Type

// What the form's `useWatch` calls returned.
interface FormValues {
	readonly directory: string
	readonly name: string
	readonly slug: string
	readonly ticketDescription: string
	readonly ticketId: string
	readonly issueSource: IssueSource
	readonly workspaceTiming: WorkspaceTiming
}

const readFormValues = (form: Form): FormValues => ({
	directory: form.getValues('directory'),
	name: form.getValues('name'),
	slug: form.getValues('slug'),
	ticketDescription: form.getValues('ticketDescription'),
	ticketId: form.getValues('ticketId'),
	issueSource: form.getValues('issueSource'),
	workspaceTiming: form.getValues('workspaceTiming'),
})

const sameFormValues = (left: FormValues, right: FormValues) =>
	left.directory === right.directory &&
	left.name === right.name &&
	left.slug === right.slug &&
	left.ticketDescription === right.ticketDescription &&
	left.ticketId === right.ticketId &&
	left.issueSource === right.issueSource &&
	left.workspaceTiming === right.workspaceTiming

const formValuesStream = (form: Form): Stream.Stream<FormValues> =>
	zustandStream(
		{
			subscribe: (changed) => form.subscribe({ formState: { values: true }, callback: changed }),
			getState: () => readFormValues(form),
		},
		(values) => values,
	).pipe(Stream.changesWith(sameFormValues))

// What the form reads from `useNewTaskFormStore`.
interface StoreSnapshot {
	readonly registered: boolean
	readonly isSubmitting: boolean
	readonly createdTaskId: string | null
	readonly createTaskStatus: OperationStatus | undefined
	readonly showLargeWorkspaceConfirm: boolean
	readonly saveDraftDialogOpen: boolean
	readonly slugManuallyEdited: boolean
	readonly nameManuallyEdited: boolean
}

const readStore = (state: StoreState): StoreSnapshot => ({
	registered: state.form !== null,
	isSubmitting: state.submitState.isSubmitting,
	createdTaskId: state.submitState.createdTaskId,
	createTaskStatus: state.submitState.operations.find((op) => op.id === 'create-task')?.status,
	showLargeWorkspaceConfirm: state.showLargeWorkspaceConfirm,
	saveDraftDialogOpen: state.saveDraftDialogOpen,
	slugManuallyEdited: state.slugManuallyEdited,
	nameManuallyEdited: state.nameManuallyEdited,
})

const sameStore = (left: StoreSnapshot, right: StoreSnapshot) =>
	left.registered === right.registered &&
	left.isSubmitting === right.isSubmitting &&
	left.createdTaskId === right.createdTaskId &&
	left.createTaskStatus === right.createTaskStatus &&
	left.showLargeWorkspaceConfirm === right.showLargeWorkspaceConfirm &&
	left.saveDraftDialogOpen === right.saveDraftDialogOpen &&
	left.slugManuallyEdited === right.slugManuallyEdited &&
	left.nameManuallyEdited === right.nameManuallyEdited

// The resolvers the React component kept in refs: a pipeline step waits on one until the user answers.
interface Mailbox {
	saveDraft: ((shouldBlock: boolean) => void) | null
	action: ((action: 'retry' | 'skip') => void) | null
	workspaceAction: ((action: WorkspaceNowUserAction) => void) | null
	largeWorkspace: ((result: { allowed: boolean; always: boolean }) => void) | null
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

const launchConfigurationOf = () => {
	const settings = useSettingsStore.getState()
	return getDefaultLaunchConfiguration({
		defaultAgent: settings.defaultAgent,
		defaultClaudeCodeModel: settings.defaultClaudeCodeModel,
		defaultCodelayerProvider: settings.defaultCodelayerProvider,
		defaultCodelayerAnthropicModel: settings.defaultCodelayerAnthropicModel,
		defaultCodelayerCopilotModel: settings.defaultCodelayerCopilotModel,
		defaultCodelayerCodexModel: settings.defaultCodelayerCodexModel,
		defaultCodelayerXaiModel: settings.defaultCodelayerXaiModel,
		defaultCodelayerFirepassModel: settings.defaultCodelayerFirepassModel,
		useFoldCodingAgent: settings.useFoldCodingAgent,
	})
}

type LaunchConfiguration = ReturnType<typeof launchConfigurationOf>

const launchEffortOf = (
	agent: LaunchConfiguration['codingAgent'],
	provider: LaunchConfiguration['provider'],
	model: string,
) => {
	const settings = useSettingsStore.getState()
	return getDefaultSessionEffort({
		codingAgent: agent,
		provider,
		model,
		defaultClaudeCodeEffort: settings.defaultClaudeCodeEffort,
		defaultCodelayerAnthropicEffort: settings.defaultCodelayerAnthropicEffort,
		defaultCodelayerCodexEffort: settings.defaultCodelayerCodexEffort,
	})
}

const launchFastModeOf = (
	agent: LaunchConfiguration['codingAgent'],
	provider: LaunchConfiguration['provider'],
	model: string,
) => {
	const settings = useSettingsStore.getState()
	return getDefaultSessionFastMode({
		codingAgent: agent,
		provider,
		model,
		defaultClaudeCodeFastMode: settings.defaultClaudeCodeFastMode,
		defaultCodelayerCodexFastMode: settings.defaultCodelayerCodexFastMode,
	})
}

// `useForm({ resolver, defaultValues, reValidateMode: 'onChange' })`: the hook builds its form with the same call.
const createNewTaskForm = (props: Props): Form => {
	const settings = useSettingsStore.getState()
	const taskSettings = useTaskSettingsStore.getState()
	const { existingDraft, initialName, initialSlug, initialWorkflow } = props
	const defaultLaunchConfig = launchConfigurationOf()
	const created = createFormControl<NewTaskFormV2Input>({
		resolver: standardSchemaResolver(NewTaskFormV2Schema),
		defaultValues: {
			name: existingDraft?.name ?? initialName ?? '',
			slug: existingDraft?.slug ?? initialSlug ?? (initialName ? generateTaskSlug(initialName) : ''),
			directory: existingDraft?.default_working_directory ?? settings.defaultDirectory,
			issueSource: getInitialIssueSource(existingDraft, taskSettings.v2IssueSource),
			workflow: normalizeSelectableWorkflow(initialWorkflow ?? taskSettings.v2Workflow),
			workspaceTiming:
				(initialWorkflow ?? taskSettings.v2Workflow) === 'oneshot' && taskSettings.v2WorkspaceTiming === 'later'
					? 'never'
					: taskSettings.v2WorkspaceTiming,
			ticketDescription: existingDraft?.ticket_description ?? '',
			ticketId: existingDraft?.ticket_id ?? '',
			codingAgent: defaultLaunchConfig.codingAgent,
			provider: defaultLaunchConfig.provider,
			model: defaultLaunchConfig.model,
			effort: launchEffortOf(
				defaultLaunchConfig.codingAgent,
				defaultLaunchConfig.provider,
				defaultLaunchConfig.model,
			),
			fastMode: launchFastModeOf(
				defaultLaunchConfig.codingAgent,
				defaultLaunchConfig.provider,
				defaultLaunchConfig.model,
			),
		},
		reValidateMode: 'onChange',
	})
	// `useForm` returns the same object plus `formState`; sections read the form's methods, not that snapshot.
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

const authUserIdNow = (): string | null => (hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null)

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

const sessionActionsOf = (user: Pick<UserInfoState, 'dbOrganizationId' | 'userId'>) => {
	const sync = readBridge(SyncBridge)
	const syncInternal = readBridge(SyncInternalBridge)
	if (sync === null) {
		throw new Error('useSync must be used within a SyncProvider')
	}
	if (syncInternal === null) {
		throw new Error('useSyncInternal must be used within a SyncProvider')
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
		user.userId ?? '',
		user.dbOrganizationId ?? '',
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

// `applyDirectoryAxisPreferences(hostId, directory, isRemoteHost)`.
const applyDirectoryAxisPreferences = (input: {
	readonly form: Form
	readonly hostId: string
	readonly directory: string
	readonly isRemoteHost: boolean
	readonly executionMode: WorkspaceNowExecutionMode
}) => {
	const { form, hostId, directory, isRemoteHost, executionMode } = input
	if (!hostId || !directory) {
		return
	}
	const saved = useWorkspacePreferencesStore.getState().getDirectoryAxisPreferences(hostId, directory)
	if (!saved) {
		return
	}
	form.setValue('issueSource', saved.issueSource)
	form.setValue('workflow', normalizeSelectableWorkflow(saved.workflow))
	const remoteSafeTiming =
		saved.workspaceTiming === 'now' && isRemoteHost && executionMode === 'form' ? 'later' : saved.workspaceTiming
	const effectiveWorkflow = normalizeSelectableWorkflow(saved.workflow)
	const effectiveTiming = effectiveWorkflow === 'oneshot' && remoteSafeTiming === 'later' ? 'never' : remoteSafeTiming
	form.setValue('workspaceTiming', effectiveTiming)
}

// `dispatchSubmit` for the helpers that expect the reducer's dispatch.
const dispatchSubmit = (action: SubmitAction) => {
	const state = useNewTaskFormStore.getState()
	switch (action.type) {
		case 'START_SUBMIT':
			state.startSubmit()
			break
		case 'SET_OPERATIONS':
			state.setOperations(action.operations)
			break
		case 'APPEND_OPERATIONS':
			state.appendOperations(action.operations)
			break
		case 'UPDATE_OP':
			state.updateOperation(action.id, action.updates)
			break
		case 'SET_CREATED_TASK_ID':
			state.setCreatedTaskId(action.taskId)
			break
		case 'FINISH_SUBMIT':
			state.finishSubmit()
			break
		case 'ABORT_SUBMIT':
			state.abortSubmit()
			break
	}
}

const updateOp = (id: string, updates: Partial<SubmitOperation>) => {
	useNewTaskFormStore.getState().updateOperation(id, updates)
}

// What a pipeline step reads from the form's render: taken from the Model when the user asks.
interface SubmitContext {
	readonly form: Form
	readonly mailbox: Mailbox
	readonly hostId: string
	readonly isColocated: boolean
	readonly isRemoteHost: boolean
	readonly linearLookupError: TicketLookupError | null
	readonly linearTicketUrl: string | null
	readonly jiraTicketUrl: string | null
	readonly githubRepository: GitHubRepositoryOption | null
	readonly displayName: string
	readonly displaySlug: string
	readonly authUserId: string | null
	readonly userInfo: UserInfoState
	readonly executionMode: WorkspaceNowExecutionMode
	readonly workspaceNowEligibility: ReturnType<typeof checkWorkspaceNowEligibility>
	readonly homeDirectory: string | null
	readonly effectiveWorkspaceConfig: EffectiveWorkspaceConfig | null
	readonly excludedLocalPaths: ReadonlySet<string>
	readonly primaryLocalPath: string | null
	readonly largeWorkspaceAllowedThisTime: boolean
	readonly setAsDefault: boolean
	readonly createdWithExperimentFlags: CreatedWithExperimentFlags | undefined
}

// `waitForUserAction()` and the other promises the pipeline waits on: the mailbox holds the resolver until the user answers.
const waitForUserAction = (mailbox: Mailbox) =>
	new Promise<'retry' | 'skip'>((resolve) => {
		mailbox.action = resolve
	})

const waitForWorkspaceAction = (mailbox: Mailbox) =>
	new Promise<WorkspaceNowUserAction>((resolve) => {
		mailbox.workspaceAction = resolve
	})

const askLargeWorkspaceConfirmation = (mailbox: Mailbox) =>
	new Promise<{ allowed: boolean; always: boolean }>((resolve) => {
		mailbox.largeWorkspace = resolve
		useNewTaskFormStore.getState().setShowLargeWorkspaceConfirm(true)
	})

const reportSubmitFailure = (error: unknown) => {
	console.error('Failed to create task:', error)
	toast.error(getTaskCreationError(error, TASK_CREATION_SYNC_TIMEOUT_TOAST).errorMessage)
}

// The submit handler, as the React component wrote it. Every `return` after `abortSubmit()` is the handler's own.
const runSubmit = async (ctx: SubmitContext, data: NewTaskFormV2Input) => {
	const { hostId, mailbox } = ctx
	const store = useNewTaskFormStore.getState
	const settings = useSettingsStore.getState()
	const taskSettings = useTaskSettingsStore.getState()
	const { useFoldCodingAgent } = settings
	const workspaceNowExecutionMode = ctx.executionMode
	const { autoAdvanceStructureOutlineToPR, autoAdvanceImplementationToPR, sendArtifactUpdatesToSlack } = taskSettings
	const autoAdvanceQuestionsToResearch = taskSettings.autoAdvanceResearchToDesign
	if (!hostId) {
		return
	}
	if (data.issueSource === 'linear' && ctx.linearLookupError) {
		return
	}
	// Re-entrancy guard: each entry generates a fresh task id, so a second
	// submission while one is in flight would spawn a duplicate task pipeline.
	if (store().submitState.isSubmitting) {
		return
	}

	const launchProvider =
		data.codingAgent === 'codelayer'
			? getCodelayerProviderForLaunch(data.provider, useFoldCodingAgent)
			: data.provider
	const isGuidedWorkflow = data.workflow !== 'freeform'
	const usesResearchSequence =
		data.workflow === 'rpi' || data.workflow === 'outline_only' || data.workflow === 'prd_tdd'
	const usesStructureToImplementationSequence =
		data.workflow === 'rpi' || data.workflow === 'outline_only' || data.workflow === 'prd_tdd'
	const shouldLaunchInitialSession = isGuidedWorkflow
	store().startSubmit()
	let keepErrorVisible = false
	const taskActions = taskActionsOf()
	const { client } = readApi()
	const sync = readBridge(SyncBridge)
	if (sync === null) {
		throw new Error('useSync must be used within a SyncProvider')
	}
	const { tasksCollection, sessionsCollection } = sync

	try {
		const effectiveWorkspaceTiming =
			data.workspaceTiming !== 'never' && ctx.isColocated && (isTauri() || isElectron())
				? (await readWorkspaceConfig(data.directory, 'repo')).isInsideGitRepository === false
					? 'never'
					: 'now'
				: data.workspaceTiming
		if (effectiveWorkspaceTiming === 'now' && !ctx.workspaceNowEligibility.eligible) {
			toast.error(ctx.workspaceNowEligibility.reason ?? 'Worktree setup is not available')
			store().abortSubmit()
			return
		}

		// Validate directory for colocated hosts
		if (ctx.isColocated) {
			const validation = await validateDirectoryExists(data.directory)
			if (!validation.valid) {
				toast.error(validation.error ?? 'Working directory does not exist')
				store().abortSubmit()
				return
			}
		}

		// Update default directory if checkbox is checked
		if (ctx.setAsDefault && data.directory) {
			settings.setDefaultDirectory(data.directory)
		}

		const taskId = uuidv7()
		const slug = ctx.displaySlug || generateTaskSlug(data.name)
		const effectiveName = ctx.displayName || data.name

		// Resolve ticket metadata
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

		// workspaceTiming = now: run all setup BEFORE creating the task row
		let workingDirectory = data.directory
		// Workspace snapshot built from the pipeline results (worktree:now only),
		// plus the creator's expanded local base dir for their task_user_settings row.
		let workspaceState: WorkspaceState | undefined
		let workspaceSpec: WorkspaceSpec | undefined
		let workspaceSetupState: WorkspaceSetupState | undefined
		let localWorkspaceBaseDirectory: string | undefined
		if (
			effectiveWorkspaceTiming === 'now' &&
			ctx.effectiveWorkspaceConfig &&
			(isTauri() || isElectron()) &&
			(ctx.isColocated || (ctx.isRemoteHost && workspaceNowExecutionMode === 'daemon'))
		) {
			let pathTransform: ((path: string) => string) | undefined
			if (workspaceNowExecutionMode === 'daemon') {
				const launchingHomeDirectory = ctx.homeDirectory
				if (!launchingHomeDirectory) {
					toast.error(
						'Cannot create portable worktree paths because the launching home directory is unavailable',
					)
					store().abortSubmit()
					return
				}
				pathTransform = (path) => normalizePathToHome(path, launchingHomeDirectory)
			}

			const loadedState = await readWorkspaceConfigLoadState(data.directory, readWorkspaceConfig)
			if (loadedState.status === 'error') {
				toast.error(`Fix ${loadedState.file} before creating worktrees`, {
					description: loadedState.message,
				})
				store().abortSubmit()
				return
			}
			if (loadedState.status !== 'ready') {
				toast.error('Workspace config is required to create worktrees now')
				store().abortSubmit()
				return
			}
			const selectedRepos = loadedState.config.repos.filter((repo) => !ctx.excludedLocalPaths.has(repo.localPath))
			if (selectedRepos.length === 0) {
				toast.error('Select at least one repository to create worktrees now')
				store().abortSubmit()
				return
			}
			// Resolve the primary repo: per-task override wins, single-repo
			// selections are implicitly primary. Exactly one repo must be primary.
			const resolvedRepos = applyPrimaryRepoSelection(selectedRepos, ctx.primaryLocalPath)
			if (resolvedRepos.filter((repo) => repo.primary).length !== 1) {
				toast.error('Select a primary repository to create worktrees now', {
					description:
						'Sessions launch in the primary repo by default; Claude settings / MCP configuration follow the launch repo.',
				})
				store().abortSubmit()
				return
			}
			const config = { ...loadedState.config, repos: resolvedRepos }

			// Large-workspace check
			if (
				needsLargeWorkspaceConfirmation(config, {
					allowedThisTime: ctx.largeWorkspaceAllowedThisTime,
					alwaysAllow: useWorkspacePreferencesStore.getState().largeWorkspaceAlwaysAllow,
				})
			) {
				const { allowed } = await askLargeWorkspaceConfirmation(mailbox)
				if (!allowed) {
					store().abortSubmit()
					return
				}
			}

			let preparedWorkspace
			try {
				preparedWorkspace = prepareWorkspaceNowTaskCreation({
					config,
					selectedDirectory: data.directory,
					taskSlug: slug,
					pathTransform,
				})
			} catch (error) {
				toast.error('Cannot prepare portable worktree paths', {
					description: error instanceof Error ? error.message : String(error),
				})
				store().abortSubmit()
				return
			}
			const { repoInputs } = preparedWorkspace
			workspaceSpec = preparedWorkspace.workspaceSpec

			if (workspaceNowExecutionMode === 'daemon') {
				workingDirectory = preparedWorkspace.primaryWorkingDirectory
			} else {
				const pipelineResult = await runWorkspaceNowPipeline({
					selectedDirectory: data.directory,
					repos: config.repos,
					repoInputs,
					dispatchSubmit,
					updateOp,
					waitForWorkspaceAction: () => waitForWorkspaceAction(mailbox),
				})

				if (!pipelineResult.ok) {
					if (pipelineResult.aborted) {
						store().abortSubmit()
					} else {
						keepErrorVisible = true
					}
					return
				}

				workingDirectory = pipelineResult.workingDirectory
				workspaceState = buildWorkspaceState(repoInputs, config.repos, pipelineResult.createResults)
				workspaceSetupState = buildFinishedWorkspaceSetupState({
					repoInputs,
					createResults: pipelineResult.createResults,
					setupResults: pipelineResult.setupResults,
					acceptedSkips: pipelineResult.acceptedSkips,
					userId: ctx.authUserId ?? '',
					startedAt: pipelineResult.startedAt,
					finishedAt: pipelineResult.finishedAt,
				})
				localWorkspaceBaseDirectory = parentDirectory(pipelineResult.workingDirectory) ?? undefined
				keepErrorVisible = true
			}
		}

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
		const inlineTicketContent =
			data.issueSource === 'inline'
				? (buildInlineTicketContent({ effectiveName, description: data.ticketDescription }) ?? undefined)
				: undefined

		// Create the task, durable setup row, ticket artifact, and guided first session atomically.
		const createTaskInput: Parameters<typeof taskActions.createTask>[0] = {
			createdWithExperimentFlags: ctx.createdWithExperimentFlags,
			id: taskId,
			userId: ctx.authUserId ?? '',
			dbOrganizationId: ctx.userInfo.dbOrganizationId ?? '',
			name: effectiveName,
			slug: slug || undefined,
			defaultWorkingDirectory: workingDirectory,
			ticketContent: inlineTicketContent,
			workflowType: data.workflow === 'freeform' ? undefined : data.workflow,
			worktreeTiming: effectiveWorkspaceTiming,
			// Ticket linkage is independent of launching a guided session: a freeform
			// task created from a Linear/Jira ticket must still carry its ticket_id /
			// ticket_provider (otherwise server-side auto-advance can never fire, and the
			// task only *looks* linked via its name). Mirrors the draft-save path.
			ticketId: ticketIdValue,
			ticketUrl: ticketUrlValue,
			ticketDescription: data.issueSource === 'inline' ? data.ticketDescription?.trim() : undefined,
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
				usesStructureToImplementationSequence && effectiveWorkspaceTiming === 'later'
					? autoAdvanceStructureOutlineToPR
					: undefined
			createTaskInput.autoAdvanceImplementationToPr =
				data.workflow === 'oneshot'
					? autoAdvanceImplementationToPR
					: usesStructureToImplementationSequence
						? autoAdvanceStructureOutlineToPR
						: undefined
		}

		if (workspaceSpec) {
			createTaskInput.workspaceSpec = workspaceSpec
			createTaskInput.hostId = hostId
		}
		if (workspaceState) {
			createTaskInput.workspaceState = workspaceState
			createTaskInput.workspaceSetupState = workspaceSetupState
			createTaskInput.localWorkspaceBaseDirectory = localWorkspaceBaseDirectory
			createTaskInput.hostId = hostId
		}
		if (firstSessionParams && firstSessionId && firstSessionEventId) {
			createTaskInput.firstSession = {
				id: firstSessionId,
				eventId: firstSessionEventId,
				title: firstSessionParams.title,
				text: firstSessionParams.prompt,
				workingDirectory,
				hostId,
				codingAgent: resolvedCodingAgent,
				provider: launchProvider,
				model: data.model,
				effort: data.effort ?? launchEffortOf(data.codingAgent, launchProvider, data.model),
				fastMode: resolveNewSessionFastMode({
					codingAgent: data.codingAgent,
					fastMode: data.fastMode ?? launchFastModeOf(data.codingAgent, launchProvider, data.model),
					useFoldCodingAgent,
				}),
				permissionsMode: firstSessionParams.permissionsMode,
			}
		}

		const transaction = taskActions.createTask(createTaskInput)

		store().setCreatedTaskId(taskId)
		const usesDaemonDrivenWorkspaceSetup =
			workspaceNowExecutionMode === 'daemon' && effectiveWorkspaceTiming === 'now' && workspaceSpec !== undefined

		if (usesDaemonDrivenWorkspaceSetup) {
			await transaction.isPersisted.promise
			const slackNotificationsMuted = workflowUsesRpiArtifactPipeline(data.workflow)
				? !sendArtifactUpdatesToSlack
				: false
			client.tasks.update({ taskId, slackNotificationsMuted }).catch((error) => {
				captureException(error, {
					extra: { action: 'createTaskSlackNotificationSetting', taskId },
				})
			})
			void readRouter().navigate({ to: '/tasks/$taskId', params: { taskId }, replace: true })
			return
		}

		if (!shouldLaunchInitialSession) {
			try {
				await transaction.isPersisted.promise
			} catch (persistError) {
				if (!isTaskPersistenceUncertain(persistError)) {
					toast.error(getRejectedTaskCreationError(persistError).errorMessage)
					store().abortSubmit()
					return
				}
				captureException(persistError, { extra: { action: 'createTask', taskId } })
			}

			void readRouter().navigate({ to: '/tasks/$taskId', params: { taskId }, replace: true })
			store().finishSubmit()
			return
		}

		// Wait for task to be persisted then run setup operations
		const createTaskOps: SubmitOperation[] = [
			{ id: 'create-task', name: 'Creating task', status: 'running', scope: 'task' },
		]
		if (inlineTicketContent) {
			createTaskOps.push({
				id: 'write-ticket',
				name: 'Writing ticket.md',
				status: 'running',
				scope: 'task',
			})
		}
		createTaskOps.push({
			id: 'launch-session',
			name: 'Launching session',
			status: 'running',
			scope: 'session',
		})
		if (effectiveWorkspaceTiming === 'now') {
			store().appendOperations(createTaskOps)
		} else {
			store().setOperations(createTaskOps)
		}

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
						'Task creation sync timed out. Click Retry to check again or Skip to continue.',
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

		// Persist the task's initial Slack mute state (owner-only, task-level column). UI copy is positive
		// ("Send new artifacts and comments to Slack") while the column is a muted boolean, so write the
		// inverse. Best-effort: a failure here must never block task creation or the session launch.
		const slackNotificationsMuted = workflowUsesRpiArtifactPipeline(data.workflow)
			? !sendArtifactUpdatesToSlack
			: false
		client.tasks.update({ taskId, slackNotificationsMuted }).catch((error) => {
			captureException(error, {
				extra: { action: 'createTaskSlackNotificationSetting', taskId },
			})
		})

		void readRouter().navigate({ to: '/tasks/$taskId', params: { taskId }, replace: true })
	} catch (err) {
		reportSubmitFailure(err)
	} finally {
		if (!keepErrorVisible) {
			store().finishSubmit()
		}
	}
}

// `handleConfigureWorkspaceWithAgent`.
interface ConfigureContext {
	readonly form: Form
	readonly hostId: string
	readonly draftId: string | undefined
	readonly displaySlug: string
	readonly userInfo: UserInfoState
	readonly githubRepository: GitHubRepositoryOption | null
}

const configureWorkspaceWithAgent = async (ctx: ConfigureContext) => {
	const { form, hostId } = ctx
	const dir = form.getValues('directory')
	if (!dir) {
		return
	}
	if (!hostId) {
		toast.error('No daemon host available')
		return
	}

	const saveAction = draftSaveActionFor(form.getValues(), ctx.draftId)
	if (saveAction === 'auto-save' || saveAction === 'prompt') {
		await Promise.resolve(
			saveDraft({
				values: form.getValues(),
				draftId: ctx.draftId,
				displaySlug: ctx.displaySlug,
				taskActions: taskActionsOf(),
				userId: ctx.userInfo.userId,
				dbOrganizationId: ctx.userInfo.dbOrganizationId,
				githubRepository: ctx.githubRepository,
			}),
		)
	}

	const defaultLaunchConfig = launchConfigurationOf()
	const sessionId = uuidv7()
	const eventId = uuidv7()
	const sessionTx = sessionActionsOf(ctx.userInfo).launchSession({
		id: sessionId,
		eventId,
		title: 'Configure workspace',
		text: '/rpi:configure-workspaces',
		workingDirectory: dir,
		hostId,
		codingAgent: defaultLaunchConfig.codingAgent,
		provider: defaultLaunchConfig.provider,
		model: defaultLaunchConfig.model,
		effort: launchEffortOf(
			defaultLaunchConfig.codingAgent,
			defaultLaunchConfig.provider,
			defaultLaunchConfig.model,
		),
		fastMode: launchFastModeOf(
			defaultLaunchConfig.codingAgent,
			defaultLaunchConfig.provider,
			defaultLaunchConfig.model,
		),
		permissionsMode: 'default',
	})

	try {
		await sessionTx.isPersisted.promise
		void readRouter().navigate({ to: '/sessions/$sessionId', params: { sessionId } })
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error)
		toast.error('Failed to launch workspace configuration session', { description: message })
		captureException(error instanceof Error ? error : new Error(message), {
			extra: { action: 'configureWorkspaceWithAgent', sessionId },
		})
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

// `useBlocker({ shouldBlockFn, enableBeforeUnload: false })`: held for as long as the Subscription is declared.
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
					// Submitting the form creates the task and navigates to it: never block that navigation.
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
	ChangedFormValues: { values: opaque<FormValues>() },
	ChangedStore: { store: opaque<StoreSnapshot>() },
	ChangedDaemonDrivenSetup: { enabled: Schema.Boolean },
	ChangedFastModeAcknowledged: { acknowledged: Schema.Boolean },
	ChangedAuthUser: { userId: Schema.NullOr(Schema.String) },
	ChangedUserInfo: { userInfo: opaque<UserInfoState>() },
	ChangedEffectiveHost: { host: opaque<UseEffectiveHostResult>() },
	ChangedHomeDirectory: { directory: Schema.String },
	ChangedWorkspaceConfig: { loadState: opaque<WorkspaceConfigLoadState>() },
	ChangedStoredRepoExclusions: { exclusions: opaque<RepoExclusions | undefined>() },
	ChangedPrimaryLocalPath: { localPath: Schema.NullOr(Schema.String) },
	DebouncedTicketId: { value: Schema.String },
	DebouncedJiraTicketId: { value: Schema.String },
	DebouncedDescription: { value: Schema.String },
	ChangedTicketFetch: { ticket: opaque<TicketFetch>() },
	ChangedTitleGeneration: { title: opaque<TitleAutoGenerateState>() },
	ChangedGitHubConfigured: { configured: Schema.Boolean },
	ChangedGitHubConnections: { result: opaque<GitHubConnectionsResult>() },
	ChangedGitHubRepositories: { results: opaque<ReadonlyArray<GitHubRepositoriesResult>>() },
	ChangedGitHubPreview: { result: opaque<GitHubIssuePreviewResult>() },
	DebouncedGitHubIssueInput: { value: Schema.String },
	ChangedRememberedRepositoryKey: { key: Schema.NullOr(Schema.String) },
	ChangedCreatedTask: { exists: Schema.Boolean },
	PickedHost: { hostId: Schema.String },
	BlurredDirectory: {},
	ToggledSetAsDefault: { checked: Schema.Boolean },
	RequestedPersistIssueSourceAxis: { issueSource: IssueSourceSchema },
	RequestedPersistWorkflowAxis: { workflow: WorkflowSchema, workspaceTiming: WorkspaceTimingSchema },
	RequestedPersistTimingAxis: { workspaceTiming: WorkspaceTimingSchema },
	RequestedSelectGitHubRepository: { repository: opaque<GitHubRepositoryOption>() },
	RequestedChangeGitHubIssueInput: { value: Schema.String },
	RequestedConfigureWorkspaceWithAgent: {},
	ToggledFastMode: { next: Schema.Boolean },
	RequestedOpenChangeFastModeWarning: { open: Schema.Boolean },
	ConfirmedFastModeWarning: { dontAskAgain: Schema.Boolean },
	RequestedSubmit: {},
	RequestedCancel: {},
	RequestedRetryCreateTask: {},
	RequestedRetryOperation: {},
	RequestedRetryWorkspaceOperation: {},
	RequestedSkipOperation: {},
	RequestedProceedAnywayOperation: {},
	RequestedRemoveAllOperation: {},
	RequestedReset: {},
	RequestedSkipToTask: {},
	AllowedLargeWorkspaceThisTime: {},
	AlwaysAllowedLargeWorkspace: {},
	CancelledLargeWorkspace: {},
	RequestedSaveDraftDialogSave: {},
	RequestedSaveDraftDialogDiscard: {},
	RequestedCloseSaveDraftDialog: {},
	PressedSubmitShortcut: {},
	PressedEscape: {},
})
type MessageType = typeof Message.Type

const Model = Schema.Struct({
	form: opaque<Form>(),
	values: opaque<FormValues>(),
	store: opaque<StoreSnapshot>(),
	daemonDriven: Schema.Boolean,
	fastModeAcknowledged: Schema.Boolean,
	pendingEnableFastMode: Schema.Boolean,
	authUserId: Schema.NullOr(Schema.String),
	userInfo: opaque<UserInfoState>(),
	host: opaque<UseEffectiveHostResult>(),
	homeDirectory: Schema.NullOr(Schema.String),
	workspaceConfig: opaque<WorkspaceConfigLoadState>(),
	storedExclusions: opaque<RepoExclusions | undefined>(),
	primaryLocalPath: Schema.NullOr(Schema.String),
	debouncedTicketId: Schema.String,
	debouncedJiraTicketId: Schema.String,
	debouncedDescription: Schema.String,
	ticketFetch: opaque<TicketFetch>(),
	title: opaque<TitleAutoGenerateState>(),
	// The settings store's `githubConfigured`: without GitHub keys on this deployment no GitHub query runs.
	githubConfigured: Schema.Boolean,
	githubConnections: Schema.NullOr(opaque<GitHubConnectionsResult>()),
	githubRepositoryResults: opaque<ReadonlyArray<GitHubRepositoriesResult>>(),
	githubPreview: Schema.NullOr(opaque<GitHubIssuePreviewResult>()),
	debouncedGitHubIssueInput: Schema.String,
	rememberedRepositoryKey: Schema.NullOr(Schema.String),
	selectedRepositoryKey: Schema.NullOr(Schema.String),
	createdTaskExists: Schema.Boolean,
	largeWorkspaceAllowedThisTime: Schema.Boolean,
	setAsDefault: Schema.Boolean,
	mailbox: opaque<Mailbox>(),
})
type ModelType = typeof Model.Type
type Ctx = Component.Update<ModelType, MessageType, never, Props>

const noop = <A>(effect: Effect.Effect<A>) => effect.pipe(Effect.as(Component.noop))

const EnsureLastUsedHostId = Command.make('app/newTaskForm/EnsureLastUsedHostId', {}, () => noop(ensureLastUsedHostId))

const EnsureRememberedRepositoryKey = Command.make('app/newTaskForm/EnsureRememberedRepositoryKey', {}, () =>
	noop(ensureRememberedRepositoryKey),
)

const RememberRepositoryKey = Command.make(
	'app/newTaskForm/RememberRepositoryKey',
	{ args: { key: Schema.String } },
	({ key }) => noop(rememberRepositoryKey(key)),
)

// The render-time sync of the derived name and slug back into the form.
const SyncDerivedValues = Command.make(
	'app/newTaskForm/SyncDerivedValues',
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

// `persistAxisPreferences(partial)`.
const PersistAxisPreferences = Command.make(
	'app/newTaskForm/PersistAxisPreferences',
	{
		args: {
			form: opaque<Form>(),
			hostId: Schema.String,
			directory: Schema.String,
			issueSource: Schema.optional(IssueSourceSchema),
			workflow: Schema.optional(WorkflowSchema),
			workspaceTiming: Schema.optional(WorkspaceTimingSchema),
		},
	},
	({ form, hostId, directory, ...partial }) =>
		noop(
			Effect.sync(() => {
				if (!hostId || !directory) {
					return
				}
				const preferences: Pick<DirectoryAxisPreferences, 'issueSource' | 'workflow' | 'workspaceTiming'> = {
					issueSource: partial.issueSource ?? form.getValues('issueSource'),
					workflow: partial.workflow ?? form.getValues('workflow'),
					workspaceTiming: partial.workspaceTiming ?? form.getValues('workspaceTiming'),
				}
				useWorkspacePreferencesStore.getState().setDirectoryAxisPreferences(hostId, directory, preferences)
			}),
		),
)

// `handleDirectoryBlur`: the saved axes of the typed directory.
const ApplyAxisPreferences = Command.make(
	'app/newTaskForm/ApplyAxisPreferences',
	{
		args: {
			form: opaque<Form>(),
			hostId: Schema.String,
			isRemoteHost: Schema.Boolean,
			executionMode: ExecutionModeSchema,
		},
	},
	({ form, hostId, isRemoteHost, executionMode }) =>
		noop(
			Effect.sync(() =>
				applyDirectoryAxisPreferences({
					form,
					hostId,
					directory: form.getValues('directory'),
					isRemoteHost,
					executionMode,
				}),
			),
		),
)

// `handleHostChange`.
const ChangeHost = Command.make(
	'app/newTaskForm/ChangeHost',
	{
		args: {
			form: opaque<Form>(),
			hostId: Schema.String,
			localHostId: Schema.NullOr(Schema.String),
			executionMode: ExecutionModeSchema,
		},
	},
	({ form, hostId, localHostId, executionMode }) =>
		noop(
			Effect.sync(() => {
				useNewTaskFormStore.getState().setUserSelectedHostId(hostId)
				writeLastUsedHostId(hostId)
				applyDirectoryAxisPreferences({
					form,
					hostId,
					directory: form.getValues('directory'),
					isRemoteHost: Boolean(localHostId && hostId !== localHostId),
					executionMode,
				})
			}),
		),
)

// `setGitHubIssueInput`.
const SetTicketId = Command.make(
	'app/newTaskForm/SetTicketId',
	{ args: { form: opaque<Form>(), value: Schema.String } },
	({ form, value }) => noop(Effect.sync(() => form.setValue('ticketId', value, { shouldValidate: true }))),
)

// `commitFastMode(next)`.
const CommitFastMode = Command.make(
	'app/newTaskForm/CommitFastMode',
	{ args: { form: opaque<Form>(), next: Schema.Boolean } },
	({ form, next }) => noop(Effect.sync(() => form.setValue('fastMode', next, { shouldDirty: true }))),
)

// The fast mode guard's `confirm`: remember the choice, then enable.
const ConfirmFastMode = Command.make(
	'app/newTaskForm/ConfirmFastMode',
	{ args: { form: opaque<Form>(), dontAskAgain: Schema.Boolean } },
	({ form, dontAskAgain }) =>
		noop(
			confirmFastModeToggle(
				dontAskAgain,
				Effect.sync(() => form.setValue('fastMode', true, { shouldDirty: true })),
			),
		),
)

const ConfigureWorkspaceWithAgent = Command.make(
	'app/newTaskForm/ConfigureWorkspaceWithAgent',
	{ args: { context: opaque<ConfigureContext>() } },
	({ context }) => noop(Effect.promise(() => configureWorkspaceWithAgent(context))),
)

// `form.handleSubmit(onSubmit)()`: validate, then run the pipeline on the resolver's output.
const SubmitForm = Command.make(
	'app/newTaskForm/SubmitForm',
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

const UserActionKind = Schema.Literals([
	'retry-create-task',
	'retry-operation',
	'skip-operation',
	'skip-to-task',
	'workspace-retry',
	'workspace-proceed-anyway',
	'workspace-remove-all',
	'reset',
	'cancel',
])

// The handlers of the progress section's buttons: each answers what a pipeline step waits for.
const ResolveUserAction = Command.make(
	'app/newTaskForm/ResolveUserAction',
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
					case 'workspace-retry':
						mailbox.workspaceAction?.('retry')
						mailbox.workspaceAction = null
						return
					case 'workspace-proceed-anyway':
						mailbox.workspaceAction?.('proceed_anyway')
						mailbox.workspaceAction = null
						return
					case 'workspace-remove-all':
						mailbox.workspaceAction?.('remove_all')
						mailbox.workspaceAction = null
						return
					case 'reset':
						state.abortSubmit()
						return
					case 'cancel':
						readRouter().history.back()
						return
				}
			}),
		),
)

// The task row appeared while the create step waits on Retry or Skip: retry for the user.
const RetryOnCreatedTask = Command.make(
	'app/newTaskForm/RetryOnCreatedTask',
	{ args: { mailbox: opaque<Mailbox>() } },
	({ mailbox }) =>
		noop(
			Effect.sync(() => {
				mailbox.action?.('retry')
				mailbox.action = null
			}),
		),
)

const LargeWorkspaceChoice = Schema.Literals(['allow-this-time', 'always-allow', 'cancel'])

const ResolveLargeWorkspaceConfirmation = Command.make(
	'app/newTaskForm/ResolveLargeWorkspaceConfirmation',
	{ args: { choice: LargeWorkspaceChoice, mailbox: opaque<Mailbox>() } },
	({ choice, mailbox }) =>
		noop(
			Effect.sync(() => {
				useNewTaskFormStore.getState().setShowLargeWorkspaceConfirm(false)
				if (choice === 'always-allow') {
					useWorkspacePreferencesStore.getState().setLargeWorkspaceAlwaysAllow(true)
				}
				mailbox.largeWorkspace?.({ allowed: choice !== 'cancel', always: choice === 'always-allow' })
				mailbox.largeWorkspace = null
			}),
		),
)

// `handleSaveDraftDialogSave`, then the dialog closes once the save settles (`onOpenChange(false)`).
const SaveDraftFromDialog = Command.make(
	'app/newTaskForm/SaveDraftFromDialog',
	{ args: { context: opaque<BlockerInput>(), mailbox: opaque<Mailbox>() } },
	({ context, mailbox }) =>
		noop(
			Effect.promise(async () => {
				// When gating a blocked navigation the blocker performs the navigation once we resolve;
				// when opened directly (e.g. the escape hotkey) navigate back here.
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
	'app/newTaskForm/DiscardDraftFromDialog',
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
	'app/newTaskForm/CloseSaveDraftDialog',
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

// The `escape` hotkey: blur the focused element, or navigate back (the draft blocker takes it from there).
const HandleEscape = Command.make('app/newTaskForm/HandleEscape', {}, () =>
	noop(
		Effect.sync(() => {
			const activeEl = document.activeElement
			const isBodyOrNull = !activeEl || activeEl === document.body
			if (!isBodyOrNull && activeEl instanceof HTMLElement) {
				activeEl.blur()
			} else {
				readRouter().history.back()
			}
		}),
	),
)

// What `NewTaskFormV2Wired` derived during render from the form, the stores and the queries.
const derive = (model: ModelType, props: Props) => {
	const { values, host, workspaceConfig, store, ticketFetch, title } = model
	const executionMode = getWorkspaceNowExecutionMode(model.daemonDriven)
	const effectiveWorkspaceConfig = workspaceConfig.status === 'ready' ? workspaceConfig.config : null
	const { excludedLocalPaths } = repoSelectionOf(workspaceConfig, model.storedExclusions)

	const workspaceNowEligibility = checkWorkspaceNowEligibility({
		isRemoteHost: host.isRemoteHost,
		isTauri: isTauri() || isElectron(),
		config: workspaceConfig.status === 'loading' ? null : effectiveWorkspaceConfig,
		executionMode,
	})
	const selectedWorkspaceRepoCount = effectiveWorkspaceConfig
		? effectiveWorkspaceConfig.repos.filter((repo) => !excludedLocalPaths.has(repo.localPath)).length
		: 0
	const hasDeselectedAllWorkspaceRepos =
		values.workspaceTiming === 'now' &&
		workspaceNowEligibility.eligible &&
		(effectiveWorkspaceConfig?.repos.length ?? 0) > 1 &&
		selectedWorkspaceRepoCount === 0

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

	return {
		executionMode,
		effectiveWorkspaceConfig,
		excludedLocalPaths,
		workspaceNowEligibility,
		hasDeselectedAllWorkspaceRepos,
		workspaceNowBlocked: values.workspaceTiming === 'now' && !workspaceNowEligibility.eligible,
		linearLookupBlocked: values.issueSource === 'linear' && !!ticketFetch.linearLookupError,
		github,
		displayName,
		displaySlug,
	}
}

// What `useGitHubIssuePreviewSource` returned, from the results the Model keeps.
const githubOf = (model: ModelType, props: Props) => {
	const connections = model.githubConnections ?? PENDING_CONNECTIONS
	const usableConnections = usableGitHubConnections(connections)
	const { repositories, selectableRepositories } = githubRepositoryOptions(
		usableConnections,
		model.githubRepositoryResults,
	)
	const summary = githubIssuePreviewSummary({
		issueInput: model.values.ticketId,
		isConfigured: model.githubConfigured,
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

type Derived = ReturnType<typeof derive>

const submitContextOf = (model: ModelType, derived: Derived, props: Props): SubmitContext => ({
	form: model.form,
	mailbox: model.mailbox,
	hostId: model.host.hostId,
	isColocated: model.host.isColocated,
	isRemoteHost: model.host.isRemoteHost,
	linearLookupError: model.ticketFetch.linearLookupError,
	linearTicketUrl: model.ticketFetch.linearTicketUrl,
	jiraTicketUrl: model.ticketFetch.jiraTicketUrl,
	githubRepository: derived.github.selectedRepository,
	displayName: derived.displayName,
	displaySlug: derived.displaySlug,
	authUserId: model.authUserId,
	userInfo: model.userInfo,
	executionMode: derived.executionMode,
	workspaceNowEligibility: derived.workspaceNowEligibility,
	homeDirectory: model.homeDirectory,
	effectiveWorkspaceConfig: derived.effectiveWorkspaceConfig,
	excludedLocalPaths: derived.excludedLocalPaths,
	primaryLocalPath: model.primaryLocalPath,
	largeWorkspaceAllowedThisTime: model.largeWorkspaceAllowedThisTime,
	setAsDefault: model.setAsDefault,
	createdWithExperimentFlags: props.createdWithExperimentFlags,
})

const blockerInputOf = (model: ModelType, derived: Derived, props: Props): BlockerInput => ({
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
const settle = ($: Ctx, fields: Partial<ModelType>) => {
	const next: ModelType = { ...$.model, ...fields }
	const step = $.evolve(fields)
	if (!next.store.registered) {
		return step
	}
	const derived = derive(next, $.props)
	const name = derived.displayName && derived.displayName !== next.values.name ? derived.displayName : null
	const slug = derived.displaySlug && derived.displaySlug !== next.values.slug ? derived.displaySlug : null
	const synced =
		name === null && slug === null ? step : step.run(SyncDerivedValues.make({ form: next.form, name, slug }))
	return next.createdTaskExists && next.store.createTaskStatus === 'error'
		? synced.run(RetryOnCreatedTask.make({ mailbox: next.mailbox }))
		: synced
}

const initialModel = (props: Props): ModelType => {
	const form = createNewTaskForm(props)
	const values = readFormValues(form)
	return {
		form,
		values,
		store: readStore(useNewTaskFormStore.getState()),
		daemonDriven: useSettingsStore.getState().daemonDrivenWorkspaceSetupEnabled,
		fastModeAcknowledged: useSettingsStore.getState().fastModeWarningAcknowledged,
		pendingEnableFastMode: false,
		authUserId: authUserIdNow(),
		userInfo: INITIAL_USER_INFO,
		host: INITIAL_HOST,
		homeDirectory: null,
		workspaceConfig: LOADING_STATE,
		storedExclusions: undefined,
		primaryLocalPath: null,
		debouncedTicketId: values.ticketId,
		debouncedJiraTicketId: values.issueSource === 'jira' ? values.ticketId : '',
		debouncedDescription: values.ticketDescription.trim(),
		ticketFetch: IDLE_TICKET_FETCH,
		title: INITIAL_TITLE,
		githubConfigured: useSettingsStore.getState().githubConfigured,
		githubConnections: null,
		githubRepositoryResults: [],
		githubPreview: null,
		debouncedGitHubIssueInput: values.ticketId,
		rememberedRepositoryKey: null,
		selectedRepositoryKey: null,
		createdTaskExists: false,
		largeWorkspaceAllowedThisTime: false,
		setAsDefault: false,
		mailbox: { saveDraft: null, action: null, workspaceAction: null, largeWorkspace: null },
	}
}

export const NewTaskFormV2Wired = Html.component({
	name: 'NewTaskFormV2Wired',
	props: NewTaskFormV2WiredProps,
	model: Model,
	message: Message,
}).make({
	init: ($) =>
		$.set(initialModel($.props)).run(EnsureLastUsedHostId.make()).run(EnsureRememberedRepositoryKey.make()),
	update: {
		ChangedFormValues: ($, { values }) => settle($, { values }),
		ChangedStore: ($, { store }) => settle($, { store }),
		ChangedDaemonDrivenSetup: ($, { enabled }) => settle($, { daemonDriven: enabled }),
		ChangedFastModeAcknowledged: ($, { acknowledged }) => $.evolve({ fastModeAcknowledged: acknowledged }),
		ChangedAuthUser: ($, { userId }) => $.evolve({ authUserId: userId }),
		ChangedUserInfo: ($, { userInfo }) => $.evolve({ userInfo }),
		ChangedEffectiveHost: ($, { host }) => settle($, { host }),
		ChangedHomeDirectory: ($, { directory }) => $.evolve({ homeDirectory: directory }),
		ChangedWorkspaceConfig: ($, { loadState }) => settle($, { workspaceConfig: loadState }),
		ChangedStoredRepoExclusions: ($, { exclusions }) => settle($, { storedExclusions: exclusions }),
		ChangedPrimaryLocalPath: ($, { localPath }) => $.evolve({ primaryLocalPath: localPath }),
		DebouncedTicketId: ($, { value }) => $.evolve({ debouncedTicketId: value }),
		DebouncedJiraTicketId: ($, { value }) => $.evolve({ debouncedJiraTicketId: value }),
		DebouncedDescription: ($, { value }) => $.evolve({ debouncedDescription: value }),
		ChangedTicketFetch: ($, { ticket }) => settle($, { ticketFetch: ticket }),
		ChangedTitleGeneration: ($, { title }) => settle($, { title }),
		ChangedGitHubConfigured: ($, { configured }) => settle($, { githubConfigured: configured }),
		ChangedGitHubConnections: ($, { result }) => settle($, { githubConnections: result }),
		ChangedGitHubRepositories: ($, { results }) => settle($, { githubRepositoryResults: results }),
		ChangedGitHubPreview: ($, { result }) => settle($, { githubPreview: result }),
		DebouncedGitHubIssueInput: ($, { value }) => $.evolve({ debouncedGitHubIssueInput: value }),
		ChangedRememberedRepositoryKey: ($, { key }) => settle($, { rememberedRepositoryKey: key }),
		ChangedCreatedTask: ($, { exists }) => settle($, { createdTaskExists: exists }),
		PickedHost: ($, { hostId }) =>
			$.evolve({}).run(
				ChangeHost.make({
					form: $.model.form,
					hostId,
					localHostId: $.model.host.localHostId,
					executionMode: derive($.model, $.props).executionMode,
				}),
			),
		BlurredDirectory: ($) =>
			$.evolve({}).run(
				ApplyAxisPreferences.make({
					form: $.model.form,
					hostId: $.model.host.hostId,
					isRemoteHost: $.model.host.isRemoteHost,
					executionMode: derive($.model, $.props).executionMode,
				}),
			),
		ToggledSetAsDefault: ($, { checked }) => $.evolve({ setAsDefault: checked }),
		RequestedPersistIssueSourceAxis: ($, { issueSource }) =>
			$.evolve({}).run(
				PersistAxisPreferences.make({
					form: $.model.form,
					hostId: $.model.host.hostId,
					directory: $.model.values.directory,
					issueSource,
				}),
			),
		RequestedPersistWorkflowAxis: ($, { workflow, workspaceTiming }) =>
			$.evolve({}).run(
				PersistAxisPreferences.make({
					form: $.model.form,
					hostId: $.model.host.hostId,
					directory: $.model.values.directory,
					workflow,
					workspaceTiming,
				}),
			),
		RequestedPersistTimingAxis: ($, { workspaceTiming }) =>
			$.evolve({}).run(
				PersistAxisPreferences.make({
					form: $.model.form,
					hostId: $.model.host.hostId,
					directory: $.model.values.directory,
					workspaceTiming,
				}),
			),
		RequestedSelectGitHubRepository: ($, { repository }) => {
			const key = repositoryKeyOf(repository)
			return $.evolve({ selectedRepositoryKey: key }).run(RememberRepositoryKey.make({ key }))
		},
		RequestedChangeGitHubIssueInput: ($, { value }) => {
			const change = changeGitHubIssueInput(value, derive($.model, $.props).github.selectableRepositories)
			if (change.repository === null) {
				return $.evolve({}).run(SetTicketId.make({ form: $.model.form, value: change.issueInput }))
			}
			const key = repositoryKeyOf(change.repository)
			return $.evolve({ selectedRepositoryKey: key })
				.run(RememberRepositoryKey.make({ key }))
				.run(SetTicketId.make({ form: $.model.form, value: change.issueInput }))
		},
		RequestedConfigureWorkspaceWithAgent: ($) => {
			const derived = derive($.model, $.props)
			return $.evolve({}).run(
				ConfigureWorkspaceWithAgent.make({
					context: {
						form: $.model.form,
						hostId: $.model.host.hostId,
						draftId: $.props.draftId,
						displaySlug: derived.displaySlug,
						userInfo: $.model.userInfo,
						githubRepository: derived.github.selectedRepository,
					},
				}),
			)
		},
		ToggledFastMode: ($, { next }) =>
			decideFastModeToggle($.model.fastModeAcknowledged, next) === 'warn'
				? $.evolve({ pendingEnableFastMode: true })
				: $.evolve({}).run(CommitFastMode.make({ form: $.model.form, next })),
		RequestedOpenChangeFastModeWarning: ($, { open }) => $.evolve({ pendingEnableFastMode: open }),
		ConfirmedFastModeWarning: ($, { dontAskAgain }) =>
			$.evolve({ pendingEnableFastMode: false }).run(ConfirmFastMode.make({ form: $.model.form, dontAskAgain })),
		RequestedSubmit: ($) =>
			$.evolve({}).run(SubmitForm.make({ context: submitContextOf($.model, derive($.model, $.props), $.props) })),
		RequestedCancel: ($) => $.evolve({}).run(ResolveUserAction.make({ kind: 'cancel', mailbox: $.model.mailbox })),
		RequestedRetryCreateTask: ($) =>
			$.evolve({}).run(ResolveUserAction.make({ kind: 'retry-create-task', mailbox: $.model.mailbox })),
		RequestedRetryOperation: ($) =>
			$.evolve({}).run(ResolveUserAction.make({ kind: 'retry-operation', mailbox: $.model.mailbox })),
		RequestedRetryWorkspaceOperation: ($) =>
			$.evolve({}).run(ResolveUserAction.make({ kind: 'workspace-retry', mailbox: $.model.mailbox })),
		RequestedSkipOperation: ($) =>
			$.evolve({}).run(ResolveUserAction.make({ kind: 'skip-operation', mailbox: $.model.mailbox })),
		RequestedProceedAnywayOperation: ($) =>
			$.evolve({}).run(ResolveUserAction.make({ kind: 'workspace-proceed-anyway', mailbox: $.model.mailbox })),
		RequestedRemoveAllOperation: ($) =>
			$.evolve({}).run(ResolveUserAction.make({ kind: 'workspace-remove-all', mailbox: $.model.mailbox })),
		RequestedReset: ($) => $.evolve({}).run(ResolveUserAction.make({ kind: 'reset', mailbox: $.model.mailbox })),
		RequestedSkipToTask: ($) =>
			$.evolve({}).run(ResolveUserAction.make({ kind: 'skip-to-task', mailbox: $.model.mailbox })),
		AllowedLargeWorkspaceThisTime: ($) =>
			$.evolve({ largeWorkspaceAllowedThisTime: true }).run(
				ResolveLargeWorkspaceConfirmation.make({ choice: 'allow-this-time', mailbox: $.model.mailbox }),
			),
		AlwaysAllowedLargeWorkspace: ($) =>
			$.evolve({ largeWorkspaceAllowedThisTime: true }).run(
				ResolveLargeWorkspaceConfirmation.make({ choice: 'always-allow', mailbox: $.model.mailbox }),
			),
		CancelledLargeWorkspace: ($) =>
			$.evolve({}).run(ResolveLargeWorkspaceConfirmation.make({ choice: 'cancel', mailbox: $.model.mailbox })),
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
		PressedSubmitShortcut: ($) => {
			const derived = derive($.model, $.props)
			const submitDisabled =
				!derived.displayName.trim() ||
				!$.model.values.directory?.trim() ||
				!$.model.host.hostId ||
				$.model.store.isSubmitting ||
				derived.workspaceNowBlocked ||
				derived.hasDeselectedAllWorkspaceRepos ||
				derived.linearLookupBlocked
			return submitDisabled
				? $.model
				: $.evolve({}).run(SubmitForm.make({ context: submitContextOf($.model, derived, $.props) }))
		},
		PressedEscape: ($) => $.evolve({}).run(HandleEscape.make()),
	},
	subscriptions: ({ props, model }) => {
		const { values, store } = model
		const ticketFetchMode =
			values.issueSource === 'linear' ? 'linear' : values.issueSource === 'jira' ? 'jira' : 'freeform'
		const derived = derive(model, props)
		const { github } = derived
		const githubEnabled = values.issueSource === 'github' && model.githubConfigured
		const usableConnections =
			model.githubConnections === null ? [] : usableGitHubConnections(model.githubConnections)
		const previewRequest = githubIssuePreviewRequest({
			enabled: githubEnabled,
			selectedRepository: github.selectedRepository,
			debouncedIssueInput: model.debouncedGitHubIssueInput,
		})
		const formKey = [props.initialName ?? '', props.initialSlug ?? ''].filter(Boolean).join('-') || 'new'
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
				'daemon-driven-setup',
				zustandStream(useSettingsStore, (state) => state.daemonDrivenWorkspaceSetupEnabled).pipe(
					Stream.map((enabled) => Message.ChangedDaemonDrivenSetup({ enabled })),
				),
			),
			Subscription.make(
				'fast-mode-acknowledged',
				fastModeWarningAcknowledgedStream().pipe(
					Stream.map((acknowledged) => Message.ChangedFastModeAcknowledged({ acknowledged })),
				),
			),
			Subscription.make(
				'auth-user',
				bridgeStream(AuthBridge).pipe(
					Stream.map((auth) => auth.user?.id ?? null),
					Stream.changes,
					Stream.map((userId) => Message.ChangedAuthUser({ userId })),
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
				'home-directory',
				homeDirectoryStream().pipe(Stream.map((directory) => Message.ChangedHomeDirectory({ directory }))),
			),
			Subscription.make('workspace-config', [values.directory], ([directory]) =>
				workspaceConfigLoadStateStream(directory).pipe(
					Stream.map((loadState) => Message.ChangedWorkspaceConfig({ loadState })),
				),
			),
			Subscription.make('stored-repo-exclusions', [model.host.hostId, values.directory], ([hostId, directory]) =>
				storedRepoExclusionsStream(hostId, directory).pipe(
					Stream.map((exclusions) => Message.ChangedStoredRepoExclusions({ exclusions })),
				),
			),
			Subscription.make('primary-local-path', [values.directory], ([directory]) =>
				primaryLocalPathStream(directory).pipe(
					Stream.map((localPath) => Message.ChangedPrimaryLocalPath({ localPath })),
				),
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
			Subscription.make(
				'github-configured',
				githubConfiguredStream().pipe(
					Stream.map((configured) => Message.ChangedGitHubConfigured({ configured })),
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
			Subscription.make('created-task', [store.createdTaskId], ([taskId]) =>
				syncLiveQueryStream((q, sync) =>
					taskId === null
						? undefined
						: q.from({ tasks: sync.tasksCollection }).where(({ tasks }) => eq(tasks.id, taskId)),
				).pipe(Stream.map((read) => Message.ChangedCreatedTask({ exists: (read.data?.length ?? 0) > 0 }))),
			),
			Subscription.make(
				'submit-shortcut',
				hotkeyStream('mod+enter', {
					enableOnFormTags: true,
					enableOnContentEditable: true,
					scopes: [HOTKEY_SCOPES.TASK_NEW],
					preventDefault: true,
				}).pipe(Stream.map(() => Message.PressedSubmitShortcut())),
			),
			!store.saveDraftDialogOpen &&
				Subscription.make(
					'escape',
					hotkeyStream('escape', {
						enableOnFormTags: true,
						enableOnContentEditable: true,
						scopes: [HOTKEY_SCOPES.TASK_NEW],
						preventDefault: true,
					}).pipe(Stream.map(() => Message.PressedEscape())),
				),
			store.registered &&
				Subscription.make('scope-task-new', [formKey], () =>
					hotkeyScopeStream({ scope: HOTKEY_SCOPES.TASK_NEW, componentName: 'NewTaskPageV2' }),
				),
			store.saveDraftDialogOpen &&
				Subscription.make(
					'scope-save-draft-dialog',
					hotkeyScopeStream({
						scope: HOTKEY_SCOPES.SAVE_DRAFT_DIALOG,
						rootScopeDisabled: true,
						componentName: 'SaveDraftDialog',
					}),
				),
			!store.isSubmitting &&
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
		const { store } = model
		// A section reads the form from the store, so nothing draws until the form is registered there.
		if (!store.registered) {
			return h.div.class('flex h-full flex-col')
		}
		const derived = derive(model, h.props)
		const { github } = derived
		return h.div.class('contents').children(
			h.div.class('flex flex-col h-full').children(
				h.div.class('scrollbar-hide flex-1 overflow-auto p-4 pb-20 [contain:layout]').children(
					h.div
						.class('mx-auto grid max-w-7xl md:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)] md:items-start')
						.children(
							h.form
								.class('flex flex-col gap-6 md:mx-auto md:w-full md:max-w-2xl')
								.on('submit', Message.RequestedSubmit(), { preventDefault: true })
								.children(
									HostDirectorySection(h, {
										props: { setAsDefault: model.setAsDefault },
										onEmit: {
											PickedHost: ({ hostId }) => Message.PickedHost({ hostId }),
											BlurredDirectory: () => Message.BlurredDirectory(),
											ToggledSetAsDefault: ({ checked }) =>
												Message.ToggledSetAsDefault({ checked }),
										},
									}),
									IssueSourceSection(h, {
										props: {
											isFetchingTicket: model.ticketFetch.isFetchingTicket,
											isFetchingJiraTicket: model.ticketFetch.isFetchingJiraTicket,
											linearLookupError: model.ticketFetch.linearLookupError,
											githubRepositories: github.repositories,
											selectedGitHubRepository: github.selectedRepository,
											githubPreview: github.preview,
											isFetchingGitHubPreview: github.isFetchingPreview,
											githubInputError: github.inputError,
											githubEnabled: github.isEnabled,
											githubDisabledReason: github.disabledReason,
										},
										onEmit: {
											RequestedPersistAxisPreferences: ({ issueSource }) =>
												Message.RequestedPersistIssueSourceAxis({ issueSource }),
											RequestedSelectGitHubRepository: ({ repository }) =>
												Message.RequestedSelectGitHubRepository({ repository }),
											RequestedChangeGitHubIssueInput: ({ value }) =>
												Message.RequestedChangeGitHubIssueInput({ value }),
										},
									}),
									NameSlugSection(h, {
										props: {
											displayName: derived.displayName,
											displaySlug: derived.displaySlug,
											isGeneratingTitle: model.title.isGeneratingTitle,
										},
									}),
									WorkflowSection(h, {
										props: {},
										onEmit: {
											RequestedPersistAxisPreferences: ({ workflow, workspaceTiming }) =>
												Message.RequestedPersistWorkflowAxis({ workflow, workspaceTiming }),
										},
									}),
									WorkspaceSetupSection(h, {
										props: {},
										onEmit: {
											RequestedConfigureWorkspaceWithAgent: () =>
												Message.RequestedConfigureWorkspaceWithAgent(),
											RequestedPersistAxisPreferences: ({ workspaceTiming }) =>
												Message.RequestedPersistTimingAxis({ workspaceTiming }),
										},
									}),
									AgentConfigSection(h, {
										props: { hostId: model.host.hostId },
										onEmit: { ToggledFastMode: ({ next }) => Message.ToggledFastMode({ next }) },
									}),
									FormActionsSection(h, {
										props: {
											displayName: derived.displayName,
											linearLookupBlocked: derived.linearLookupBlocked,
										},
										onEmit: {
											RequestedSubmit: () => Message.RequestedSubmit(),
											RequestedCancel: () => Message.RequestedCancel(),
											RequestedRetryCreateTask: () => Message.RequestedRetryCreateTask(),
											RequestedRetryOperation: () => Message.RequestedRetryOperation(),
											RequestedRetryWorkspaceOperation: () =>
												Message.RequestedRetryWorkspaceOperation(),
											RequestedSkipOperation: () => Message.RequestedSkipOperation(),
											RequestedProceedAnywayOperation: () =>
												Message.RequestedProceedAnywayOperation(),
											RequestedRemoveAllOperation: () => Message.RequestedRemoveAllOperation(),
											RequestedReset: () => Message.RequestedReset(),
											RequestedSkipToTask: () => Message.RequestedSkipToTask(),
										},
									}),
								),
							WorkflowSidebarSection(h, { props: {} }),
						),
				),
				LargeWorkspaceConfirmDialog(h, {
					props: {
						open: store.showLargeWorkspaceConfirm,
						repoCount: derived.effectiveWorkspaceConfig?.repos.length ?? 0,
					},
					onEmit: {
						AllowedThisTime: () => Message.AllowedLargeWorkspaceThisTime(),
						AlwaysAllowed: () => Message.AlwaysAllowedLargeWorkspace(),
						Cancelled: () => Message.CancelledLargeWorkspace(),
					},
				}),
			),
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
		)
	},
})
