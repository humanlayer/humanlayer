import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiInputs } from '@humanlayer/riptide-api-contract/contract-router'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { isDefinedError } from '@orpc/client'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { RepositorySourceRecoveryDialog } from '@/components/RepositorySourceSetupDialog.ui'
import { workspaceOwnerDisplay } from '@/components/workspace-owner-display'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream, mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { isColocatedHost, localHostIdStream, readLocalHostIdState } from '@/hooks/use-colocated.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { isDesktop } from '@/lib/utils'

import { projectWorkspaceRepositoryKey } from './project-workspace-repository-key'
import type { Repository, WorkspaceStatus } from './ProjectWorkspaceTab'
import { ProjectWorkspaceTab } from './ProjectWorkspaceTab.ui'

type RecoveredSource = RiptideApiInputs['projectWorkspaces']['repositorySources']['recover']['source']

// What `refetchInterval` reads of the query: its data.
interface StatusQuery {
	readonly state: { readonly data: WorkspaceStatus | undefined }
}

const repositoriesIn = (status: WorkspaceStatus) =>
	status.materializations.flatMap((materialization) => materialization.repositories)

const mutationInput = (taskId: string, repository: Repository) => ({
	taskId,
	hostId: repository.status.hostId,
	repositoryIdentity: repository.status.repositoryIdentity,
	expectedUpdatedAt: repository.status.updatedAt,
})

const invalidateStatus = (taskId: string) =>
	Effect.sync(() => {
		const { queryClient: api } = readApi()
		void readQueryClient().invalidateQueries({
			queryKey: api.projectWorkspaces.getStatus.queryOptions({ input: { taskId } }).queryKey,
		})
	})

const toastError = (error: Error) => Effect.sync(() => toast.error(error.message))

const WiredProjectWorkspaceTabMessage = UiSchema.TaggedEnum({
	ChangedProjectsV2Enabled: { enabled: Schema.Boolean },
	ChangedCurrentUser: { userId: Schema.NullOr(Schema.String), profilePictureUrl: Schema.NullOr(Schema.String) },
	ChangedOrgMembers: { members: opaque<OrgMembersState>() },
	ChangedLocalHostId: { localHostId: Schema.NullOr(Schema.String) },
	ChangedStatus: { result: opaque<QueryObserverResult<WorkspaceStatus>>() },
	ClickedCopyPath: { path: Schema.String },
	ClickedRetry: { repository: opaque<Repository>() },
	ClickedSkip: { repository: opaque<Repository>() },
	ClickedChooseSource: { repository: opaque<Repository>() },
	ClickedSwitchToManaged: { repository: opaque<Repository>() },
	CancelledSourceRecovery: {},
	SavedSourceRecovery: { source: opaque<RecoveredSource>() },
	SettledRepositoryMutation: {},
	SucceededRecoverSource: {},
})

const CopyWorkspacePath = Command.make(
	'app/project-workspace/CopyWorkspacePath',
	{ args: { path: Schema.String } },
	({ path }) =>
		Effect.sync(() => {
			void navigator.clipboard?.writeText(path)
			return Component.noop
		}),
)

const RetryRepositorySetup = Command.make(
	'app/project-workspace/RetryRepositorySetup',
	{ args: { taskId: Schema.String, repository: opaque<Repository>() } },
	({ taskId, repository }) =>
		mutate(
			readApi().queryClient.projectWorkspaces.retryRepositorySetup.mutationOptions(),
			mutationInput(taskId, repository),
		).pipe(
			Effect.matchEffect({
				onSuccess: () => invalidateStatus(taskId),
				onFailure: (error) => {
					if (isDefinedError(error) && error.code === 'NOTHING_TO_RETRY') {
						return invalidateStatus(taskId).pipe(
							Effect.andThen(Effect.sync(() => toast.info('There is nothing to retry.'))),
						)
					}
					return toastError(error)
				},
			}),
			Effect.as(WiredProjectWorkspaceTabMessage.SettledRepositoryMutation()),
		),
)

const SkipRepositorySetupStep = Command.make(
	'app/project-workspace/SkipRepositorySetupStep',
	{ args: { taskId: Schema.String, repository: opaque<Repository>() } },
	({ taskId, repository }) =>
		mutate(
			readApi().queryClient.projectWorkspaces.skipRepositorySetupStep.mutationOptions(),
			mutationInput(taskId, repository),
		).pipe(
			Effect.matchEffect({ onSuccess: () => invalidateStatus(taskId), onFailure: toastError }),
			Effect.as(WiredProjectWorkspaceTabMessage.SettledRepositoryMutation()),
		),
)

const RecoverRepositorySource = Command.make(
	'app/project-workspace/RecoverRepositorySource',
	{ args: { taskId: Schema.String, repository: opaque<Repository>(), source: opaque<RecoveredSource>() } },
	({ taskId, repository, source }) =>
		mutate(readApi().queryClient.projectWorkspaces.repositorySources.recover.mutationOptions(), {
			...mutationInput(taskId, repository),
			source,
		}).pipe(
			Effect.matchEffect({
				onSuccess: () => invalidateStatus(taskId).pipe(Effect.as(true)),
				onFailure: (error) => toastError(error).pipe(Effect.as(false)),
			}),
			Effect.map((recovered) =>
				recovered
					? WiredProjectWorkspaceTabMessage.SucceededRecoverSource()
					: WiredProjectWorkspaceTabMessage.SettledRepositoryMutation(),
			),
		),
)

const noMembers: OrgMembersState = { membersMap: new Map(), isLoading: true }

const WiredProjectWorkspaceTabDef = Html.component({
	name: 'WiredProjectWorkspaceTab',
	props: Schema.Struct({ taskId: Schema.String }),
	model: Schema.Struct({
		projectsV2Enabled: Schema.Boolean,
		userId: Schema.NullOr(Schema.String),
		userPictureUrl: Schema.NullOr(Schema.String),
		members: opaque<OrgMembersState>(),
		localHostId: Schema.NullOr(Schema.String),
		// `null` until the status query delivered its first result: React's `isPending` on a cold query.
		status: Schema.NullOr(opaque<QueryObserverResult<WorkspaceStatus>>()),
		busyRepositoryKey: Schema.NullOr(Schema.String),
		sourceRecoveryRepository: Schema.NullOr(opaque<Repository>()),
		recovering: Schema.Boolean,
	}),
	message: WiredProjectWorkspaceTabMessage,
})

// The task sidebar's workspace setup tab: the status, polled every second until every repository is done or failed,
// with retry, skip and source recovery. Draw it as `WiredProjectWorkspaceTab(h, { props: { taskId } })`.
export const WiredProjectWorkspaceTab = WiredProjectWorkspaceTabDef.make({
	init: () => ({
		projectsV2Enabled: useSettingsStore.getState().projectsV2Enabled,
		userId: null,
		userPictureUrl: null,
		members: noMembers,
		localHostId: readLocalHostIdState().localHostId,
		status: null,
		busyRepositoryKey: null,
		sourceRecoveryRepository: null,
		recovering: false,
	}),
	update: {
		ChangedProjectsV2Enabled: ($, { enabled }) => $.evolve({ projectsV2Enabled: enabled }),
		ChangedCurrentUser: ($, { userId, profilePictureUrl }) =>
			$.evolve({ userId, userPictureUrl: profilePictureUrl }),
		ChangedOrgMembers: ($, { members }) => $.evolve({ members }),
		ChangedLocalHostId: ($, { localHostId }) => $.evolve({ localHostId }),
		ChangedStatus: ($, { result }) => $.evolve({ status: result }),
		ClickedCopyPath: ($, { path }) => $.run(CopyWorkspacePath.make({ path })),
		ClickedRetry: ($, { repository }) =>
			$.evolve({ busyRepositoryKey: projectWorkspaceRepositoryKey(repository) }).run(
				RetryRepositorySetup.make({ taskId: $.props.taskId, repository }),
			),
		ClickedSkip: ($, { repository }) =>
			$.evolve({ busyRepositoryKey: projectWorkspaceRepositoryKey(repository) }).run(
				SkipRepositorySetupStep.make({ taskId: $.props.taskId, repository }),
			),
		ClickedChooseSource: ($, { repository }) => $.evolve({ sourceRecoveryRepository: repository }),
		ClickedSwitchToManaged: ($, { repository }) =>
			$.evolve({ busyRepositoryKey: projectWorkspaceRepositoryKey(repository), recovering: true }).run(
				RecoverRepositorySource.make({
					taskId: $.props.taskId,
					repository,
					source: { kind: 'managed_clone' },
				}),
			),
		CancelledSourceRecovery: ($) => $.evolve({ sourceRecoveryRepository: null }),
		SavedSourceRecovery: ($, { source }) => {
			const repository = $.model.sourceRecoveryRepository
			if (!repository) {
				return $.model
			}
			return $.evolve({ busyRepositoryKey: projectWorkspaceRepositoryKey(repository), recovering: true }).run(
				RecoverRepositorySource.make({ taskId: $.props.taskId, repository, source }),
			)
		},
		SettledRepositoryMutation: ($) => $.evolve({ busyRepositoryKey: null, recovering: false }),
		SucceededRecoverSource: ($) =>
			$.evolve({ sourceRecoveryRepository: null, busyRepositoryKey: null, recovering: false }),
	},
	subscriptions: ({ props }) => [
		Subscription.make(
			'projects-v2-enabled',
			zustandStream(useSettingsStore, (state) => state.projectsV2Enabled).pipe(
				Stream.map((enabled) => WiredProjectWorkspaceTabMessage.ChangedProjectsV2Enabled({ enabled })),
			),
		),
		Subscription.make(
			'current-user',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ user }) => ({
					userId: user?.id ?? null,
					profilePictureUrl: user?.profilePictureUrl ?? null,
				})),
				Stream.changesWith(
					(left, right) => left.userId === right.userId && left.profilePictureUrl === right.profilePictureUrl,
				),
				Stream.map((user) => WiredProjectWorkspaceTabMessage.ChangedCurrentUser(user)),
			),
		),
		Subscription.make(
			'org-members',
			orgMembersStream().pipe(
				Stream.map((members) => WiredProjectWorkspaceTabMessage.ChangedOrgMembers({ members })),
			),
		),
		Subscription.make(
			'local-host-id',
			localHostIdStream().pipe(
				Stream.map((localHostId) => WiredProjectWorkspaceTabMessage.ChangedLocalHostId({ localHostId })),
			),
		),
		Subscription.make('status', [props.taskId], ([taskId]) =>
			apiQueryStream((api) => ({
				...api.queryClient.projectWorkspaces.getStatus.queryOptions({ input: { taskId } }),
				refetchInterval: (query: StatusQuery) =>
					query.state.data &&
					repositoriesIn(query.state.data).every(
						(repository) => repository.status.status === 'done' || repository.status.error !== null,
					)
						? false
						: 1_000,
			})).pipe(Stream.map((result) => WiredProjectWorkspaceTabMessage.ChangedStatus({ result }))),
		),
	],
	view: (h, model) => {
		const { status, userId, userPictureUrl, sourceRecoveryRepository } = model
		if (status === null || status.isPending) {
			return h.div.class('p-3 text-xs text-muted-foreground').children('Loading workspace setup...')
		}
		if (status.error || !status.data) {
			return h.div.class('p-3 text-xs text-destructive').children('Workspace setup could not be loaded.')
		}
		const data = status.data
		const repositories = repositoriesIn(data)
		const ownsMaterialization = repositories.every((repository) => repository.status.userId === userId)
		const mutationsEnabled = model.projectsV2Enabled && ownsMaterialization
		const ownersByUserId = new Map(
			data.materializations.map((materialization) => {
				const member = model.members.membersMap.get(materialization.userId)
				const currentUserPicture = materialization.userId === userId ? (userPictureUrl ?? undefined) : undefined
				return [
					materialization.userId,
					workspaceOwnerDisplay(member, materialization.userId, currentUserPicture),
				] as const
			}),
		)
		return ProjectWorkspaceTab(h, {
			status: data,
			mutationsEnabled,
			mutationsDisabledMessage: model.projectsV2Enabled
				? 'Only the workspace owner can retry or skip setup steps.'
				: 'Projects V2 is disabled. Setup status remains visible, but recovery actions are unavailable.',
			busyRepositoryKey: model.busyRepositoryKey,
			ownersByUserId,
			onCopyPath: (path) => WiredProjectWorkspaceTabMessage.ClickedCopyPath({ path }),
			onRetry: (repository) => WiredProjectWorkspaceTabMessage.ClickedRetry({ repository }),
			onSkip: (repository) => WiredProjectWorkspaceTabMessage.ClickedSkip({ repository }),
			onChooseSource: (repository) => WiredProjectWorkspaceTabMessage.ClickedChooseSource({ repository }),
			onSwitchToManaged: (repository) => WiredProjectWorkspaceTabMessage.ClickedSwitchToManaged({ repository }),
		}).children(
			sourceRecoveryRepository
				? RepositorySourceRecoveryDialog(h, {
						repository: {
							repositoryIdentity: sourceRecoveryRepository.status.repositoryIdentity,
							default: sourceRecoveryRepository.repository.default,
							sourcePath: sourceRecoveryRepository.status.sourcePath,
						},
						hostName:
							data.materializations.find(
								(materialization) => materialization.hostId === sourceRecoveryRepository.status.hostId,
							)?.hostName ?? sourceRecoveryRepository.status.hostId.slice(0, 8),
						isColocated:
							isDesktop() && isColocatedHost(model.localHostId, sourceRecoveryRepository.status.hostId),
						pending: model.recovering,
						onCancel: WiredProjectWorkspaceTabMessage.CancelledSourceRecovery(),
						onSave: (source) => WiredProjectWorkspaceTabMessage.SavedSourceRecovery({ source }),
					})
				: null,
		)
	},
})

const ProjectWorkspaceAttentionMonitorMessage = UiSchema.TaggedEnum({
	ChangedStatus: { needsAttention: Schema.Boolean },
	AppliedAttention: {},
})

const ProjectWorkspaceAttentionApplierEvents = UiSchema.TaggedEnum({ Applied: {} })

const ProjectWorkspaceAttentionMonitorEvents = UiSchema.TaggedEnum({ NeedsAttention: {} })

// Reports the attention request once, when it is mounted. Draws nothing.
const ProjectWorkspaceAttentionApplier = Html.component({
	name: 'ProjectWorkspaceAttentionApplier',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
	events: ProjectWorkspaceAttentionApplierEvents,
}).make({
	init: ($) => $.set({}).emit(ProjectWorkspaceAttentionApplierEvents.Applied()),
	update: {},
	view: (h) => h.text(''),
})

// Reports `NeedsAttention` each time a repository's setup fails (the status is polled every second until every
// repository is done). Draw it as `ProjectWorkspaceAttentionMonitor(h, { props: { taskId }, onEmit: { NeedsAttention: () => msg } })`.
// Draws nothing.
export const ProjectWorkspaceAttentionMonitor = Html.component({
	name: 'ProjectWorkspaceAttentionMonitor',
	props: Schema.Struct({ taskId: Schema.String }),
	model: Schema.Struct({ needsAttention: Schema.Boolean }),
	message: ProjectWorkspaceAttentionMonitorMessage,
	events: ProjectWorkspaceAttentionMonitorEvents,
}).make({
	init: () => ({ needsAttention: false }),
	update: {
		ChangedStatus: ($, { needsAttention }) => $.evolve({ needsAttention }),
		AppliedAttention: ($) => $.emit(ProjectWorkspaceAttentionMonitorEvents.NeedsAttention()),
	},
	subscriptions: ({ props }) => [
		Subscription.make('status', [props.taskId], ([taskId]) =>
			apiQueryStream((api) => ({
				...api.queryClient.projectWorkspaces.getStatus.queryOptions({ input: { taskId } }),
				refetchInterval: (query: StatusQuery) =>
					query.state.data &&
					repositoriesIn(query.state.data).every((repository) => repository.status.status === 'done')
						? false
						: 1_000,
			})).pipe(
				Stream.map((result) =>
					Boolean(
						result.data &&
						repositoriesIn(result.data).some((repository) => repository.status.error !== null),
					),
				),
				Stream.changes,
				Stream.map((needsAttention) =>
					ProjectWorkspaceAttentionMonitorMessage.ChangedStatus({ needsAttention }),
				),
			),
		),
	],
	view: (h, model) =>
		model.needsAttention
			? ProjectWorkspaceAttentionApplier(h, {
					props: {},
					onEmit: { Applied: () => ProjectWorkspaceAttentionMonitorMessage.AppliedAttention() },
				})
			: h.text(''),
})
