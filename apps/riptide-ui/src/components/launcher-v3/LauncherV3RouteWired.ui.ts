import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { isFastModeSupported } from '@humanlayer/ai/config'
import type { CreatedWithExperimentFlags } from '@humanlayer/riptide-api-contract/api/tasks/experiment-flags'
import { launcherProviderForAgent } from '@humanlayer/ui/constants/agents'
import { getModelOptionsForAgentProvider } from '@humanlayer/ui/constants/models'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { eq } from '@tanstack/db'
import type { Content } from '@tiptap/core'
import { Schema, Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { apiQueryStream, queryStream } from '@/effect-ui/query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { effectiveHostStream } from '@/hooks/use-effective-host.ui'
import { isPostHogEnabled } from '@/integrations/posthog/posthog'
import {
	latestAssignment,
	resolveWorkflowSelectorPresentation,
	workflowSelectorPresentationStream,
} from '@/integrations/posthog/workflow-selector-assignment.ui'
import { getProcessCwd } from '@/integrations/tauri/filesystem'
import { generateLauncherTaskSlug } from '@/lib/launcher-task-slug'
import { supportsAutoMode } from '@/lib/model-permissions'
import { getLastTaskLauncherLocation } from '@/lib/preferences'
import { isDesktop } from '@/lib/utils'
import {
	createLauncherV3DraftPersistence,
	importLauncherV3Draft,
	type LauncherV3DraftPersistence,
	type LauncherV3LaunchIdentity,
	type LauncherV3Recovery,
} from '@/modules/launcher-v3/launcher-v3-drafts'
import { createLauncherV3DefaultValues, type LauncherV3FormValues } from '@/modules/launcher-v3/launcher-v3-form'
import type { WorkflowSelectorPresentation } from '@/modules/launcher-v3/launcher-v3-workflow'
import { projectsV2ListQuery } from '@/queries/projects-v2'

import { LauncherV3LaunchWired } from './LauncherV3LaunchWired.ui'

export interface LauncherV3RouteInitialValues {
	name?: string
	slug?: string
	prompt?: Content
	model?: string
	permissionsMode?: LauncherV3FormValues['permissionsMode']
	workflow?: LauncherV3FormValues['workflowType']
	showWorkflow?: boolean
	/** URL hint resolved against readable non-archived projects before form mount. */
	projectId?: string
}

const PresentationSchema = Schema.Literals(['named', 'task-size'])

const modelIsAvailable = (selection: Pick<LauncherV3FormValues, 'agent' | 'provider' | 'model'>): boolean =>
	getModelOptionsForAgentProvider(selection).some(({ value }) => value === selection.model)

/** A URL hint is accepted only when it occurs in the authenticated list response. */
export function resolveInitialProjectId(
	requestedProjectId: string | undefined,
	readableProjects: ReadonlyArray<{ id: string }> | undefined,
): string | null {
	if (!requestedProjectId || !readableProjects?.some((project) => project.id === requestedProjectId)) {
		return null
	}
	return requestedProjectId
}

// The route's props, as the caller passes them. `initial`, `existingDraft` and the flags are plain data with no Schema.
const RouteProps = {
	initial: Schema.optional(opaque<LauncherV3RouteInitialValues>()),
	draftId: Schema.optional(Schema.String),
	existingDraft: Schema.optional(opaque<unknown>()),
	createdWithExperimentFlags: Schema.optional(opaque<CreatedWithExperimentFlags>()),
}

// ===== What the scope reads =====

const settingsSlice = (state: ReturnType<typeof useSettingsStore.getState>) => ({
	defaultDirectory: state.defaultDirectory,
	defaultAgent: state.defaultAgent,
	defaultClaudeCodeModel: state.defaultClaudeCodeModel,
	defaultCodelayerCodexModel: state.defaultCodelayerCodexModel,
	defaultCodelayerXaiModel: state.defaultCodelayerXaiModel,
	defaultCodelayerProvider: state.defaultCodelayerProvider,
	useFoldCodingAgent: state.useFoldCodingAgent,
	defaultClaudeCodeEffort: state.defaultClaudeCodeEffort,
	defaultCodelayerCodexEffort: state.defaultCodelayerCodexEffort,
	defaultClaudeCodeFastMode: state.defaultClaudeCodeFastMode,
	defaultCodelayerCodexFastMode: state.defaultCodelayerCodexFastMode,
	launcherV3PermissionsMode: state.launcherV3PermissionsMode,
	launcherV3WorkflowType: state.launcherV3WorkflowType,
	launcherV3AutoAdvance: state.launcherV3AutoAdvance,
	projectsV2Enabled: state.projectsV2Enabled,
})
type SettingsSlice = ReturnType<typeof settingsSlice>

interface HostSlice {
	readonly isReady: boolean
	readonly preferredHostId: string
	readonly localHostId: string | null
}

const projectsQueryStream = (enabled: boolean) =>
	apiQueryStream(({ queryClient }) => ({ ...projectsV2ListQuery(queryClient), enabled }))
type ProjectsQuery = Stream.Success<ReturnType<typeof projectsQueryStream>>

const recoveryTaskStream = (draftId: string | null) =>
	syncLiveQueryStream((q, { tasksCollection }) => {
		if (draftId === null) {
			return undefined
		}
		return q
			.from({ tasks: tasksCollection })
			.where(({ tasks }) => eq(tasks.id, draftId))
			.select(({ tasks }) => ({
				id: tasks.id,
				is_draft: tasks.is_draft,
				archived: tasks.archived,
				resource_owner_user_id: tasks.resource_owner_user_id,
			}))
	})
type RecoveryTaskRead = Stream.Success<ReturnType<typeof recoveryTaskStream>>

const recoveryFirstSessionStream = (firstSessionId: string | null) =>
	syncLiveQueryStream((q, { sessionsCollection }) => {
		if (firstSessionId === null) {
			return undefined
		}
		return q
			.from({ sessions: sessionsCollection })
			.where(({ sessions }) => eq(sessions.id, firstSessionId))
			.select(({ sessions }) => ({ id: sessions.id }))
	})
type RecoveryFirstSessionRead = Stream.Success<ReturnType<typeof recoveryFirstSessionStream>>

const processCwdStream = (enabled: boolean) =>
	queryStream({
		queryKey: ['launcher-v3-process-cwd'],
		queryFn: getProcessCwd,
		enabled,
		staleTime: Number.POSITIVE_INFINITY,
	})
type ProcessCwdQuery = Stream.Success<ReturnType<typeof processCwdStream>>

const recoveryResolutionStream = (input: {
	readonly enabled: boolean
	readonly authScopeKey: string
	readonly userId: string
	readonly persistence: LauncherV3DraftPersistence
	readonly storedRecovery: LauncherV3Recovery
	readonly taskPresent: boolean
	readonly isDraft: boolean | null
	readonly archived: boolean | null
	readonly ownerUserId: string | null
	readonly launchFirstSessionId: string | null
	readonly launchState: string | null
	readonly firstSessionRowId: string | null
}) => {
	const { persistence, storedRecovery } = input
	const unauthorizedOrArchived = input.taskPresent && (input.archived === true || input.ownerUserId !== input.userId)
	const launchConfirmed =
		input.taskPresent && !input.isDraft && input.launchState === 'launching' && input.firstSessionRowId !== null
	return queryStream({
		queryKey: [
			'launcher-v3-recovery-resolution',
			input.authScopeKey,
			storedRecovery.draftId,
			input.isDraft,
			input.archived,
			input.ownerUserId,
			input.launchFirstSessionId,
			input.launchState,
			input.firstSessionRowId,
		],
		enabled: input.enabled,
		queryFn: (): LauncherV3Recovery | null => {
			if (unauthorizedOrArchived || launchConfirmed) {
				persistence.removeRecovery(storedRecovery.draftId)
				persistence.removeExtras(storedRecovery.draftId)
				persistence.removeLaunchIdentity(storedRecovery.draftId)
				return null
			}
			return storedRecovery
		},
		staleTime: Number.POSITIVE_INFINITY,
		gcTime: 0,
	})
}
type RecoveryResolution = Stream.Success<ReturnType<typeof recoveryResolutionStream>>

// ===== The outer component: the auth scope and the experiment's assignment =====

const RouteMessage = UiSchema.TaggedEnum({
	ChangedAuthScope: { userId: Schema.NullOr(Schema.String), organizationId: Schema.NullOr(Schema.String) },
	ChangedWorkflowPresentation: { presentation: Schema.NullOr(PresentationSchema) },
})

const scopeNow = () => {
	if (!hasBridge(AuthBridge)) {
		return { userId: null, organizationId: null }
	}
	const { user, organizationId } = readBridge(AuthBridge)
	return { userId: user?.id ?? null, organizationId: organizationId ?? null }
}

// `useWorkflowSelectorPresentation(userId)` for `init`.
const presentationNow = (userId: string | null): WorkflowSelectorPresentation | null =>
	latestAssignment !== undefined && latestAssignment.userId === userId ? latestAssignment.presentation : null

// ===== The scope: everything the launcher's first frame is made from =====

const ScopeMessage = UiSchema.TaggedEnum({
	ChangedSettings: { settings: opaque<SettingsSlice>() },
	ChangedEffectiveHost: { host: opaque<HostSlice>() },
	ChangedProjectsQuery: { result: opaque<ProjectsQuery>() },
	ChangedRecoveryTask: { read: opaque<RecoveryTaskRead>() },
	ChangedRecoveryFirstSession: { read: opaque<RecoveryFirstSessionRead>() },
	ChangedRecoveryResolution: { result: opaque<RecoveryResolution>() },
	ChangedProcessCwd: { result: opaque<ProcessCwdQuery>() },
	ShownComposer: {},
})

const ScopeProps = Schema.Struct({
	...RouteProps,
	userId: Schema.String,
	organizationId: Schema.String,
	initialWorkflowPresentation: PresentationSchema,
})
type ScopeProps = typeof ScopeProps.Type

const ScopeModel = Schema.Struct({
	// `useState(() => initialWorkflowPresentation)`.
	workflowPresentation: PresentationSchema,
	composerShown: Schema.Boolean,
	settings: opaque<SettingsSlice>(),
	effectiveHost: opaque<HostSlice>(),
	projectsQuery: Schema.NullOr(opaque<ProjectsQuery>()),
	// The storage reads `useMemo` made once for this scope.
	draftPersistence: opaque<LauncherV3DraftPersistence>(),
	storedRecovery: Schema.NullOr(opaque<LauncherV3Recovery>()),
	recoveryLaunchIdentity: Schema.NullOr(opaque<LauncherV3LaunchIdentity>()),
	// Host and settings updates must not allocate another slug for the same initial identity.
	initialSlug: Schema.String,
	recoveryTaskRead: Schema.NullOr(opaque<RecoveryTaskRead>()),
	recoveryFirstSessionRead: Schema.NullOr(opaque<RecoveryFirstSessionRead>()),
	recoveryResolution: Schema.NullOr(opaque<RecoveryResolution>()),
	processCwd: Schema.NullOr(opaque<ProcessCwdQuery>()),
})
type ScopeModel = typeof ScopeModel.Type

const derive = (model: ScopeModel, props: ScopeProps) => {
	const { settings, effectiveHost, projectsQuery } = model
	const hostId = effectiveHost.preferredHostId
	const hostIsLocal = hostId !== '' && hostId === effectiveHost.localHostId
	const rememberedLocation = hostId ? getLastTaskLauncherLocation(hostId) : null
	const candidateProjectId =
		props.initial?.projectId ?? (rememberedLocation?.type === 'project' ? rememberedLocation.projectId : undefined)
	const projectsEnabled = settings.projectsV2Enabled && candidateProjectId !== undefined
	const projectsSucceeded = projectsQuery?.isSuccess === true
	const initialProjectId =
		settings.projectsV2Enabled && projectsSucceeded
			? resolveInitialProjectId(candidateProjectId, projectsQuery?.data?.projects)
			: null
	const initialProjectResolved =
		candidateProjectId === undefined ||
		!settings.projectsV2Enabled ||
		projectsSucceeded ||
		projectsQuery?.isError === true
	const recoveryTask = model.recoveryTaskRead?.data?.[0]
	const launching = model.recoveryLaunchIdentity?.state === 'launching'
	const recoveryTaskReady = model.recoveryTaskRead?.isReady === true
	const firstSessionReady = model.recoveryFirstSessionRead?.isReady === true
	const firstSessionRowId = model.recoveryFirstSessionRead?.data?.[0]?.id ?? null
	const rememberedDirectory = rememberedLocation?.type === 'directory' ? rememberedLocation.directory : null
	const configuredDirectory = settings.defaultDirectory.trim() || null
	const needsProcessCwd = !model.composerShown && hostIsLocal && !rememberedDirectory && !configuredDirectory
	const usableRecovery = model.storedRecovery ? (model.recoveryResolution?.data ?? null) : null
	const willRestoreRecovery = Boolean(
		usableRecovery && !props.initial?.name?.trim() && !props.initial?.prompt && !props.initial?.projectId,
	)
	const ready =
		model.effectiveHost.isReady &&
		initialProjectResolved &&
		!(needsProcessCwd && (model.processCwd === null || model.processCwd.isPending)) &&
		!(model.storedRecovery && !recoveryTaskReady) &&
		!(launching && !firstSessionReady) &&
		!(model.storedRecovery && model.recoveryResolution?.isSuccess !== true)
	return {
		hostId,
		candidateProjectId,
		projectsEnabled,
		initialProjectId,
		recoveryTask,
		launching,
		firstSessionRowId,
		firstSessionReady,
		recoveryTaskReady,
		rememberedDirectory,
		configuredDirectory,
		needsProcessCwd,
		usableRecovery,
		willRestoreRecovery,
		ready,
	}
}

const defaultValuesOf = (model: ScopeModel, props: ScopeProps, derived: ReturnType<typeof derive>) => {
	const { settings } = model
	const { initial, draftId, existingDraft, createdWithExperimentFlags } = props
	const agent =
		settings.defaultAgent === 'codelayer' ? (settings.useFoldCodingAgent ? 'fold' : 'codelayer') : 'claude'
	const provider =
		agent === 'fold' && settings.defaultCodelayerProvider === 'xai' ? 'xai' : launcherProviderForAgent(agent)
	const configuredModel =
		agent === 'codelayer' || agent === 'fold'
			? provider === 'xai'
				? settings.defaultCodelayerXaiModel
				: settings.defaultCodelayerCodexModel
			: settings.defaultClaudeCodeModel
	const candidateModel = initial?.model ?? configuredModel
	const selectedModel = modelIsAvailable({ agent, provider, model: candidateModel })
		? candidateModel
		: (getModelOptionsForAgentProvider({ agent, provider })[0]?.value ?? candidateModel)
	const title = initial?.name ?? ''
	const rememberedPermissionsMode = initial?.permissionsMode ?? settings.launcherV3PermissionsMode
	const permissionsMode =
		agent === 'claude' && rememberedPermissionsMode === 'auto' && !supportsAutoMode(selectedModel)
			? 'default'
			: rememberedPermissionsMode
	let fastMode = settings.defaultClaudeCodeFastMode
	if (agent === 'codelayer') {
		fastMode = settings.defaultCodelayerCodexFastMode
	}
	if (agent === 'fold') {
		fastMode = false
	}
	// The saved choice belongs to the user, not the model: drop it when the default model cannot run it.
	if (!isFastModeSupported(agent, provider, selectedModel, fastMode)) {
		fastMode = false
	}
	const fresh = createLauncherV3DefaultValues({
		title,
		slug: model.initialSlug,
		prompt: initial?.prompt ?? null,
		hostId: derived.hostId || null,
		directory: derived.rememberedDirectory ?? derived.configuredDirectory ?? model.processCwd?.data ?? '',
		projectId: derived.initialProjectId,
		agent,
		provider,
		model: selectedModel,
		effort:
			agent === 'codelayer' || agent === 'fold'
				? settings.defaultCodelayerCodexEffort
				: settings.defaultClaudeCodeEffort,
		fastMode,
		permissionsMode,
		// A URL workflow overrides the remembered setting as an initial value
		// only; drafts and user edits stay authoritative after mount. Freeform
		// is the only workflow whose menu default disables auto advance.
		workflowType: initial?.workflow ?? settings.launcherV3WorkflowType,
		autoAdvance: initial?.workflow ? initial.workflow !== 'freeform' : settings.launcherV3AutoAdvance,
		graphRevealed: initial?.showWorkflow === true,
		workflowPresentation: model.workflowPresentation,
		worktreeTiming: isDesktop() ? 'now' : 'later',
		createdWithExperimentFlags: createdWithExperimentFlags ?? null,
	})
	if (draftId) {
		return importLauncherV3Draft({
			defaults: fresh,
			draftRow: existingDraft,
			localExtras: model.draftPersistence.readExtras(draftId),
		})
	}
	if (derived.willRestoreRecovery && derived.usableRecovery) {
		return importLauncherV3Draft({
			defaults: fresh,
			localExtras: {
				...derived.usableRecovery.values,
				hostId: derived.usableRecovery.values.hostId ?? fresh.hostId,
			},
		})
	}
	return fresh
}

const LauncherV3RouteWiredForScope = Html.component({
	name: 'LauncherV3RouteWiredForScope',
	props: ScopeProps,
	model: ScopeModel,
	message: ScopeMessage,
	restore: false,
}).make({
	init: ({ props }) => {
		const draftPersistence = createLauncherV3DraftPersistence(window.localStorage, {
			userId: props.userId,
			organizationId: props.organizationId,
		})
		const storedRecovery = props.draftId ? null : (draftPersistence.readRecovery() ?? null)
		return {
			workflowPresentation: props.initialWorkflowPresentation,
			composerShown: false,
			settings: settingsSlice(useSettingsStore.getState()),
			effectiveHost: { isReady: false, preferredHostId: '', localHostId: null },
			projectsQuery: null,
			draftPersistence,
			storedRecovery,
			recoveryLaunchIdentity: storedRecovery
				? (draftPersistence.readLaunchIdentity(storedRecovery.draftId) ?? null)
				: null,
			initialSlug: props.initial?.slug ?? generateLauncherTaskSlug(props.initial?.name ?? ''),
			recoveryTaskRead: null,
			recoveryFirstSessionRead: null,
			recoveryResolution: null,
			processCwd: null,
		}
	},
	update: {
		ChangedSettings: ($, { settings }) => $.evolve({ settings }),
		ChangedEffectiveHost: ($, { host }) => $.evolve({ effectiveHost: host }),
		ChangedProjectsQuery: ($, { result }) => $.evolve({ projectsQuery: result }),
		ChangedRecoveryTask: ($, { read }) => $.evolve({ recoveryTaskRead: read }),
		ChangedRecoveryFirstSession: ($, { read }) => $.evolve({ recoveryFirstSessionRead: read }),
		ChangedRecoveryResolution: ($, { result }) => $.evolve({ recoveryResolution: result }),
		ChangedProcessCwd: ($, { result }) => $.evolve({ processCwd: result }),
		ShownComposer: ($) => $.evolve({ composerShown: true }),
	},
	subscriptions: ({ model, props }) => {
		const derived = derive(model, props)
		const { storedRecovery, recoveryLaunchIdentity } = model
		const authScopeKey = `${props.userId}:${props.organizationId}`
		const recoveryTask = derived.recoveryTask
		return [
			Subscription.make(
				'settings',
				zustandStream(useSettingsStore, settingsSlice).pipe(
					Stream.changes,
					Stream.map((settings) => ScopeMessage.ChangedSettings({ settings })),
				),
			),
			Subscription.make(
				'effective-host',
				effectiveHostStream().pipe(
					Stream.map(
						({ isReady, preferredHostId, localHostId }): HostSlice => ({
							isReady,
							preferredHostId,
							localHostId,
						}),
					),
					Stream.changes,
					Stream.map((host) => ScopeMessage.ChangedEffectiveHost({ host })),
				),
			),
			Subscription.make('projects-query', [derived.projectsEnabled], ([enabled]) =>
				projectsQueryStream(enabled).pipe(
					Stream.map((result) => ScopeMessage.ChangedProjectsQuery({ result })),
				),
			),
			Subscription.make('recovery-task', [storedRecovery?.draftId ?? null], ([draftId]) =>
				recoveryTaskStream(draftId).pipe(Stream.map((read) => ScopeMessage.ChangedRecoveryTask({ read }))),
			),
			Subscription.make(
				'recovery-first-session',
				[recoveryLaunchIdentity?.state === 'launching' ? recoveryLaunchIdentity.firstSessionId : null],
				([firstSessionId]) =>
					recoveryFirstSessionStream(firstSessionId).pipe(
						Stream.map((read) => ScopeMessage.ChangedRecoveryFirstSession({ read })),
					),
			),
			storedRecovery !== null &&
				Subscription.make(
					'recovery-resolution',
					[
						derived.recoveryTaskReady && (!derived.launching || derived.firstSessionReady),
						recoveryTask !== undefined,
						recoveryTask?.is_draft ?? null,
						recoveryTask?.archived ?? null,
						recoveryTask?.resource_owner_user_id ?? null,
						recoveryLaunchIdentity?.firstSessionId ?? null,
						recoveryLaunchIdentity?.state ?? null,
						derived.firstSessionRowId,
					],
					([
						enabled,
						taskPresent,
						isDraft,
						archived,
						ownerUserId,
						launchFirstSessionId,
						launchState,
						firstSessionRowId,
					]) =>
						recoveryResolutionStream({
							enabled,
							authScopeKey,
							userId: props.userId,
							persistence: model.draftPersistence,
							storedRecovery,
							taskPresent,
							isDraft,
							archived,
							ownerUserId,
							launchFirstSessionId,
							launchState,
							firstSessionRowId,
						}).pipe(Stream.map((result) => ScopeMessage.ChangedRecoveryResolution({ result }))),
				),
			Subscription.make('process-cwd', [derived.needsProcessCwd], ([enabled]) =>
				processCwdStream(enabled).pipe(Stream.map((result) => ScopeMessage.ChangedProcessCwd({ result }))),
			),
			// `if (!composerShown) setComposerShown(true)` during the render that shows the launcher.
			derived.ready &&
				!model.composerShown &&
				Subscription.make('composer-shown', Stream.make(ScopeMessage.ShownComposer())),
		]
	},
	view: (h, model) => {
		const derived = derive(model, h.props)
		if (!derived.ready) {
			return h.text('')
		}
		const authScopeKey = `${h.props.userId}:${h.props.organizationId}`
		return LauncherV3LaunchWired(h, {
			key: authScopeKey,
			props: {
				defaultValues: defaultValuesOf(model, h.props, derived),
				initialDraftId:
					h.props.draftId ?? (derived.willRestoreRecovery ? derived.usableRecovery?.draftId : undefined),
				draftPersistence: model.draftPersistence,
			},
		})
	},
})

/**
 * The Launcher V3 route: it waits for the signed-in scope, the experiment assignment, the host, the project hint, the
 * process directory and a stored recovery, then draws the launcher with its first-frame values. Draw it as
 * `LauncherV3RouteWired(h, { props: { initial?, draftId?, existingDraft?, createdWithExperimentFlags? } })`.
 * What it reads once (the storage, the slug) is read when it starts: the route re-keys it to start over.
 */
export const LauncherV3RouteWired = Html.component({
	name: 'LauncherV3RouteWired',
	props: Schema.Struct(RouteProps),
	model: Schema.Struct({
		userId: Schema.NullOr(Schema.String),
		organizationId: Schema.NullOr(Schema.String),
		workflowPresentation: Schema.NullOr(PresentationSchema),
	}),
	message: RouteMessage,
	restore: false,
}).make({
	init: () => {
		const { userId, organizationId } = scopeNow()
		return { userId, organizationId, workflowPresentation: presentationNow(userId) }
	},
	update: {
		ChangedAuthScope: ($, { userId, organizationId }) => $.evolve({ userId, organizationId }),
		ChangedWorkflowPresentation: ($, { presentation }) => $.evolve({ workflowPresentation: presentation }),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'auth-scope',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ user, organizationId }) => ({
					userId: user?.id ?? null,
					organizationId: organizationId ?? null,
				})),
				Stream.changes,
				Stream.map((scope) => RouteMessage.ChangedAuthScope(scope)),
			),
		),
		Subscription.make('workflow-presentation', [model.userId], ([userId]) =>
			workflowSelectorPresentationStream(userId).pipe(
				Stream.map((presentation) =>
					RouteMessage.ChangedWorkflowPresentation({ presentation: presentation ?? null }),
				),
			),
		),
	],
	view: (h, model) => {
		const { userId, organizationId, workflowPresentation } = model
		const initialWorkflowPresentation = isPostHogEnabled()
			? workflowPresentation
			: resolveWorkflowSelectorPresentation(workflowPresentation ?? undefined)
		if (!userId || !organizationId || !initialWorkflowPresentation) {
			return h.text('')
		}
		const { initial, draftId, existingDraft, createdWithExperimentFlags } = h.props
		return LauncherV3RouteWiredForScope(h, {
			key: `${userId}:${organizationId}`,
			props: {
				initial,
				draftId,
				existingDraft,
				createdWithExperimentFlags,
				userId,
				organizationId,
				initialWorkflowPresentation,
			},
		})
	},
})
