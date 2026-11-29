import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card, CardContent, CardHeader, CardTitle } from '@humanlayer/ui/components/card.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import type { UseFormReturn } from 'react-hook-form'

import { LaunchDaemonEntryPoint } from '@/components/launch-daemon/LaunchDaemonEntryPoint.ui'
import { LaunchDaemonModal } from '@/components/launch-daemon/LaunchDaemonModal.ui'
import type { NewTaskFormV2Input } from '@/components/NewTaskFormV2'
import { OperationStatusRow } from '@/components/OperationStatusRow.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { readApi } from '@/effect-ui/query.ui'
import { isHostOnlineStream } from '@/hooks/live-queries/use-is-host-online.ui'
import { type SubmitOperation, type SubmitState, useNewTaskFormStore } from '@/hooks/stores/newTaskFormStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import type { UseEffectiveHostResult } from '@/hooks/use-effective-host'
import { effectiveHostStream } from '@/hooks/use-effective-host.ui'
import {
	createInitialLaunchDaemonState,
	expireHostWait,
	type LaunchDaemonState,
	type UseLaunchDaemonOptions,
} from '@/hooks/use-launch-daemon'
import {
	applyLaunchEvent,
	beginLaunch,
	canLaunchDaemon,
	hostOnlineIdentity,
	hostWaitExpiryStream,
	isLaunchDaemonRunning,
	launchDaemon,
	LaunchDaemonEvent,
	launchDaemonView,
	verifiedClaudePathStream,
} from '@/hooks/use-launch-daemon.ui'
import { LOADING_STATE } from '@/hooks/use-workspace-config-state'
import {
	repoSelectionOf,
	storedRepoExclusionsStream,
	workspaceConfigLoadStateStream,
} from '@/hooks/use-workspace-config-state.ui'
import { userInfoStream } from '@/hooks/useUserInfo.ui'
import { getWorkspaceNowExecutionMode } from '@/lib/new-task-form-helpers'
import type { RepoExclusions } from '@/lib/task-workspace-preferences'
import { isElectron, isTauri } from '@/lib/utils'
import { checkWorkspaceNowEligibility, type WorkspaceConfigLoadState } from '@/lib/workspace-config'

interface FormSnapshot {
	readonly directory: string | undefined
	readonly workspaceTiming: string | undefined
}

// `useWatch` on `directory` and `workspaceTiming`. `null` while the store holds no form.
const readSnapshot = (form: UseFormReturn<NewTaskFormV2Input> | null): FormSnapshot | null =>
	form === null
		? null
		: { directory: form.getValues('directory'), workspaceTiming: form.getValues('workspaceTiming') }

const sameSnapshot = (left: FormSnapshot | null, right: FormSnapshot | null) =>
	left === right ||
	(left !== null &&
		right !== null &&
		left.directory === right.directory &&
		left.workspaceTiming === right.workspaceTiming)

// The form is set into the store on mount and cleared on unmount; its values are watched for as long as it is there.
const formStream = (form: UseFormReturn<NewTaskFormV2Input> | null): Stream.Stream<FormSnapshot | null> =>
	form === null
		? Stream.make(null)
		: storeStream({
				subscribe: (changed) => form.subscribe({ formState: { values: true }, callback: changed }),
				read: () => readSnapshot(form),
			}).pipe(Stream.changesWith(sameSnapshot))

const settingsOf = (state: ReturnType<typeof useSettingsStore.getState>) => ({
	syncForceMode: state.syncForceMode,
	daemonDrivenWorkspaceSetupEnabled: state.daemonDrivenWorkspaceSetupEnabled,
	localDaemonEnabled: state.localDaemonEnabled,
})
type Settings = ReturnType<typeof settingsOf>

const sameSettings = (left: Settings, right: Settings) =>
	left.syncForceMode === right.syncForceMode &&
	left.daemonDrivenWorkspaceSetupEnabled === right.daemonDrivenWorkspaceSetupEnabled &&
	left.localDaemonEnabled === right.localDaemonEnabled

export const FormActionsSectionProps = Schema.Struct({
	// Form state (derived from ticket/AI in parent)
	displayName: Schema.String,
	linearLookupBlocked: Schema.optional(Schema.Boolean),
	creationBlockedReason: Schema.optional(Schema.NullOr(Schema.String)),
})

// The parent orchestrates every action and operation retry; the section only reports what was asked.
export const FormActionsSectionEvents = UiSchema.TaggedEnum({
	RequestedSubmit: {},
	RequestedCancel: {},
	RequestedRetryCreateTask: {},
	RequestedRetryOperation: { id: Schema.String },
	RequestedRetryWorkspaceOperation: { id: Schema.String },
	RequestedSkipOperation: { id: Schema.String },
	RequestedProceedAnywayOperation: { id: Schema.String },
	RequestedRemoveAllOperation: { id: Schema.String },
	RequestedReset: {},
	RequestedSkipToTask: {},
})

const FormActionsSectionModel = Schema.Struct({
	form: opaque<FormSnapshot | null>(),
	submitState: opaque<SubmitState>(),
	launchModalOpen: Schema.Boolean,
	// Unknown until the hosts have been read.
	effectiveHost: opaque<UseEffectiveHostResult | null>(),
	workspaceConfig: opaque<WorkspaceConfigLoadState>(),
	storedExclusions: opaque<RepoExclusions | undefined>(),
	settings: opaque<Settings>(),
	userId: Schema.NullOr(Schema.String),
	organizationId: Schema.NullOr(Schema.String),
	dbOrganizationId: Schema.NullOr(Schema.String),
	verifiedClaudePath: Schema.NullOr(Schema.String),
	launchDaemon: opaque<LaunchDaemonState>(),
	isTargetHostOnline: Schema.Boolean,
})

const FormActionsSectionMessage = UiSchema.TaggedEnum({
	// What the form, the stores, the providers and the live queries report.
	ChangedForm: { form: opaque<FormSnapshot | null>() },
	ChangedSubmitState: { submitState: opaque<SubmitState>() },
	ChangedLaunchModalOpen: { open: Schema.Boolean },
	ChangedEffectiveHost: { host: opaque<UseEffectiveHostResult>() },
	ChangedWorkspaceConfig: { loadState: opaque<WorkspaceConfigLoadState>() },
	ChangedStoredExclusions: { exclusions: opaque<RepoExclusions | undefined>() },
	ChangedSettings: { settings: opaque<Settings>() },
	ChangedAuth: { userId: Schema.NullOr(Schema.String), organizationId: Schema.NullOr(Schema.String) },
	ChangedUserInfo: { dbOrganizationId: Schema.NullOr(Schema.String) },
	ChangedVerifiedClaudePath: { path: Schema.NullOr(Schema.String) },
	ChangedTargetHostOnline: { isOnline: Schema.Boolean },
	ExpiredHostWait: {},
	AppliedLaunchDaemonEvent: { event: opaque<LaunchDaemonEvent>() },
	// What the buttons report.
	ClickedSubmit: {},
	ClickedCancel: {},
	ClickedLaunchDaemonEntryPoint: {},
	ClickedRetryCreateTask: {},
	ClickedSkipCreateTask: { id: Schema.String },
	ClickedRetryWorkspaceOperation: { id: Schema.String },
	ClickedProceedAnywayOperation: { id: Schema.String },
	ClickedRemoveAllOperation: { id: Schema.String },
	ClickedReset: {},
	ClickedSkipToTask: {},
	// What the children report.
	RequestedRetryOperationRow: { id: Schema.String },
	RequestedSkipOperationRow: { id: Schema.String },
	RequestedOpenChangeLaunchModal: { open: Schema.Boolean },
	RequestedLaunchDaemon: {},
	RequestedResetLaunchDaemon: {},
})

type Model = typeof FormActionsSectionModel.Type

// The hook's `setLaunchModalOpen(open)`.
const WriteLaunchModalOpen = Command.make(
	'app/new-task-form/WriteLaunchModalOpen',
	{ args: { open: Schema.Boolean } },
	({ open }) =>
		Effect.sync(() => {
			useNewTaskFormStore.getState().setLaunchModalOpen(open)
			return Component.noop
		}),
)

// `useLaunchDaemon(...).launch`, after its guard: every output line as it happens.
const LaunchLocalDaemon = Command.make(
	'app/new-task-form/LaunchLocalDaemon',
	{
		args: {
			syncMode: opaque<UseLaunchDaemonOptions['syncMode']>(),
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
		}).pipe(Stream.map((event) => FormActionsSectionMessage.AppliedLaunchDaemonEvent({ event }))),
)

// React's ref callback on the progress card: scroll it into view once when it appears.
const ScrollProgressCardIntoView = Mount.make('ScrollProgressCardIntoView', {}, (node: HTMLElement) =>
	Effect.sync(() => {
		requestAnimationFrame(() => {
			node.scrollIntoView({ behavior: 'smooth', block: 'start' })
		})
		return Component.noop
	}),
)

type OperationScope = NonNullable<SubmitOperation['scope']>

const scopeOf = (op: SubmitOperation): OperationScope => op.scope ?? (op.id.startsWith('ws-') ? 'workspace' : 'task')

const SECTION_TITLES: ReadonlyArray<{ readonly key: OperationScope; readonly title: string }> = [
	{ key: 'workspace', title: 'Workspace setup' },
	{ key: 'task', title: 'Task creation' },
	{ key: 'session', title: 'Session launch' },
]

// What the component computed in render from the form, the stores and the live queries.
const derive = (model: Model) => {
	const loadState = model.workspaceConfig
	const effectiveWorkspaceConfig = loadState.status === 'ready' ? loadState.config : null
	const workspaceNowExecutionMode = getWorkspaceNowExecutionMode(model.settings.daemonDrivenWorkspaceSetupEnabled)
	const workspaceNowEligibility = checkWorkspaceNowEligibility({
		isRemoteHost: model.effectiveHost?.isRemoteHost ?? false,
		isTauri: isTauri() || isElectron(),
		config: loadState.status === 'loading' ? null : effectiveWorkspaceConfig,
		executionMode: workspaceNowExecutionMode,
	})
	const { excludedLocalPaths } = repoSelectionOf(loadState, model.storedExclusions)
	const workspaceTiming = model.form?.workspaceTiming

	const workspaceNowBlocked = workspaceTiming === 'now' && !workspaceNowEligibility.eligible
	const selectedWorkspaceRepoCount = effectiveWorkspaceConfig
		? effectiveWorkspaceConfig.repos.filter((repo) => !excludedLocalPaths.has(repo.localPath)).length
		: 0
	const hasDeselectedAllWorkspaceRepos =
		workspaceTiming === 'now' &&
		workspaceNowEligibility.eligible &&
		(effectiveWorkspaceConfig?.repos.length ?? 0) > 1 &&
		selectedWorkspaceRepoCount === 0

	const launchState = launchDaemonView(model.launchDaemon, model.isTargetHostOnline)
	const isRunning = isLaunchDaemonRunning(launchState)
	const canLaunch = canLaunchDaemon({
		userId: model.userId,
		organizationId: model.organizationId,
		localDaemonEnabled: model.settings.localDaemonEnabled,
		isRunning,
	})
	return { workspaceNowBlocked, hasDeselectedAllWorkspaceRepos, launchState, isRunning, canLaunch }
}

// Section component for submit button, cancel, and operations progress.
//   FormActionsSection(h, { props: { displayName, linearLookupBlocked?, creationBlockedReason? }, onEmit: { RequestedSubmit, RequestedCancel, ... } })
// It reads the form and the stores itself. Draws a `contents` box around its parts, which React drew as a fragment.
export const FormActionsSection = Html.component({
	name: 'FormActionsSection',
	props: FormActionsSectionProps,
	model: FormActionsSectionModel,
	message: FormActionsSectionMessage,
	events: FormActionsSectionEvents,
}).make({
	init: () => {
		const state = useNewTaskFormStore.getState()
		return {
			form: readSnapshot(state.form),
			submitState: state.submitState,
			launchModalOpen: state.launchModalOpen,
			effectiveHost: null,
			workspaceConfig: LOADING_STATE,
			storedExclusions: undefined,
			settings: settingsOf(useSettingsStore.getState()),
			userId: null,
			organizationId: null,
			dbOrganizationId: null,
			verifiedClaudePath: null,
			launchDaemon: createInitialLaunchDaemonState(),
			isTargetHostOnline: true,
		}
	},
	update: {
		ChangedForm: ($, { form }) => $.evolve({ form }),
		ChangedSubmitState: ($, { submitState }) => $.evolve({ submitState }),
		ChangedLaunchModalOpen: ($, { open }) => $.evolve({ launchModalOpen: open }),
		ChangedEffectiveHost: ($, { host }) => $.evolve({ effectiveHost: host }),
		ChangedWorkspaceConfig: ($, { loadState }) => $.evolve({ workspaceConfig: loadState }),
		ChangedStoredExclusions: ($, { exclusions }) => $.evolve({ storedExclusions: exclusions }),
		ChangedSettings: ($, { settings }) => $.evolve({ settings }),
		ChangedAuth: ($, { userId, organizationId }) => $.evolve({ userId, organizationId }),
		ChangedUserInfo: ($, { dbOrganizationId }) => $.evolve({ dbOrganizationId }),
		ChangedVerifiedClaudePath: ($, { path }) => $.evolve({ verifiedClaudePath: path }),
		ChangedTargetHostOnline: ($, { isOnline }) => $.evolve({ isTargetHostOnline: isOnline }),
		ExpiredHostWait: ($) => $.evolve({ launchDaemon: expireHostWait }),
		// A new target host has no row yet, as the hook's query for a new identity had none.
		AppliedLaunchDaemonEvent: ($, { event }) =>
			$.evolve({
				launchDaemon: (state) => applyLaunchEvent(state, event),
				isTargetHostOnline: (isOnline) => (LaunchDaemonEvent.$is('Launched')(event) ? false : isOnline),
			}),
		ClickedSubmit: ($) => $.emit(FormActionsSectionEvents.RequestedSubmit()),
		ClickedCancel: ($) => $.emit(FormActionsSectionEvents.RequestedCancel()),
		ClickedLaunchDaemonEntryPoint: ($) =>
			$.evolve({ launchModalOpen: true }).run(WriteLaunchModalOpen.make({ open: true })),
		ClickedRetryCreateTask: ($) => $.emit(FormActionsSectionEvents.RequestedRetryCreateTask()),
		ClickedSkipCreateTask: ($, { id }) => $.emit(FormActionsSectionEvents.RequestedSkipOperation({ id })),
		ClickedRetryWorkspaceOperation: ($, { id }) =>
			$.emit(FormActionsSectionEvents.RequestedRetryWorkspaceOperation({ id })),
		ClickedProceedAnywayOperation: ($, { id }) =>
			$.emit(FormActionsSectionEvents.RequestedProceedAnywayOperation({ id })),
		ClickedRemoveAllOperation: ($, { id }) => $.emit(FormActionsSectionEvents.RequestedRemoveAllOperation({ id })),
		ClickedReset: ($) => $.emit(FormActionsSectionEvents.RequestedReset()),
		ClickedSkipToTask: ($) => $.emit(FormActionsSectionEvents.RequestedSkipToTask()),
		RequestedRetryOperationRow: ($, { id }) => $.emit(FormActionsSectionEvents.RequestedRetryOperation({ id })),
		RequestedSkipOperationRow: ($, { id }) => $.emit(FormActionsSectionEvents.RequestedSkipOperation({ id })),
		RequestedOpenChangeLaunchModal: ($, { open }) =>
			open
				? $.evolve({ launchModalOpen: true }).run(WriteLaunchModalOpen.make({ open }))
				: $.evolve({ launchModalOpen: false, launchDaemon: createInitialLaunchDaemonState() }).run(
						WriteLaunchModalOpen.make({ open }),
					),
		RequestedResetLaunchDaemon: ($) => $.evolve({ launchDaemon: createInitialLaunchDaemonState() }),
		RequestedLaunchDaemon: ($) => {
			const { model } = $
			if (!derive(model).canLaunch) {
				return model
			}
			return $.evolve({ launchDaemon: beginLaunch(model.launchDaemon) }).run(
				LaunchLocalDaemon.make({
					syncMode: model.settings.syncForceMode,
					userId: model.userId,
					organizationId: model.organizationId,
					verifiedClaudePath: model.verifiedClaudePath,
				}),
			)
		},
	},
	subscriptions: ({ model }) => {
		const directory = model.form?.directory ?? ''
		const hostId = model.effectiveHost?.hostId ?? ''
		return [
			Subscription.make(
				'new-task-form',
				zustandStream(useNewTaskFormStore, (state) => state.form).pipe(
					Stream.switchMap(formStream),
					Stream.map((form) => FormActionsSectionMessage.ChangedForm({ form })),
				),
			),
			Subscription.make(
				'submit-state',
				zustandStream(useNewTaskFormStore, (state) => state.submitState).pipe(
					Stream.map((submitState) => FormActionsSectionMessage.ChangedSubmitState({ submitState })),
				),
			),
			Subscription.make(
				'launch-modal-open',
				zustandStream(useNewTaskFormStore, (state) => state.launchModalOpen).pipe(
					Stream.map((open) => FormActionsSectionMessage.ChangedLaunchModalOpen({ open })),
				),
			),
			Subscription.make(
				'effective-host',
				effectiveHostStream().pipe(
					Stream.map((host) => FormActionsSectionMessage.ChangedEffectiveHost({ host })),
				),
			),
			Subscription.make('workspace-config', [directory], ([typed]) =>
				workspaceConfigLoadStateStream(typed).pipe(
					Stream.map((loadState) => FormActionsSectionMessage.ChangedWorkspaceConfig({ loadState })),
				),
			),
			Subscription.make('stored-exclusions', [hostId, directory], ([host, typed]) =>
				storedRepoExclusionsStream(host, typed).pipe(
					Stream.map((exclusions) => FormActionsSectionMessage.ChangedStoredExclusions({ exclusions })),
				),
			),
			Subscription.make(
				'settings',
				zustandStream(useSettingsStore, settingsOf).pipe(
					Stream.changesWith(sameSettings),
					Stream.map((settings) => FormActionsSectionMessage.ChangedSettings({ settings })),
				),
			),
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
					Stream.map((auth) => FormActionsSectionMessage.ChangedAuth(auth)),
				),
			),
			Subscription.make(
				'user-info',
				userInfoStream().pipe(
					Stream.map((info) => info.dbOrganizationId ?? null),
					Stream.changes,
					Stream.map((dbOrganizationId) => FormActionsSectionMessage.ChangedUserInfo({ dbOrganizationId })),
				),
			),
			Subscription.make(
				'verified-claude-path',
				verifiedClaudePathStream().pipe(
					Stream.map((path) => FormActionsSectionMessage.ChangedVerifiedClaudePath({ path })),
				),
			),
			Subscription.make(
				'target-host-online',
				[model.launchDaemon.targetHostId, model.dbOrganizationId, model.userId],
				([targetHostId, dbOrganizationId, userId]) =>
					isHostOnlineStream(
						hostOnlineIdentity({ targetHostId, dbOrganizationId: dbOrganizationId ?? undefined, userId }),
					).pipe(
						Stream.map((online) =>
							FormActionsSectionMessage.ChangedTargetHostOnline({ isOnline: online.isOnline }),
						),
					),
			),
			model.launchDaemon.status === 'waiting-for-host' &&
				Subscription.make('host-wait', [model.launchDaemon.targetHostId], () =>
					hostWaitExpiryStream().pipe(Stream.map(() => FormActionsSectionMessage.ExpiredHostWait())),
				),
		]
	},
	view: (h, model) => {
		const { form, submitState } = model
		if (form === null) {
			return h.text('')
		}
		const { displayName, linearLookupBlocked = false, creationBlockedReason = null } = h.props
		const hostAvailable = model.effectiveHost?.hasHosts ?? true
		const hostId = model.effectiveHost?.hostId ?? ''
		const { workspaceNowBlocked, hasDeselectedAllWorkspaceRepos, launchState, isRunning, canLaunch } = derive(model)

		const { isSubmitting, operations } = submitState
		const showSkipToTask = !!submitState.createdTaskId && submitState.isSubmitting

		const submitDisabled =
			!displayName.trim() ||
			!form.directory?.trim() ||
			!hostId ||
			isSubmitting ||
			workspaceNowBlocked ||
			hasDeselectedAllWorkspaceRepos ||
			linearLookupBlocked ||
			Boolean(creationBlockedReason)

		const operationRow = (op: SubmitOperation) => {
			const isWorkspaceOp = op.id.startsWith('ws-')
			const isWorkspaceSetupOp = op.id.startsWith('ws-setup-')
			const isCreateTaskOp = op.id === 'create-task'
			const hasError = op.status === 'error'
			const rowActionable = hasError && !isWorkspaceOp && !isCreateTaskOp

			return h.div.key(op.id).children(
				OperationStatusRow(h, {
					key: op.id,
					props: {
						name: op.name,
						status: op.status,
						errorMessage: op.errorMessage,
						resolutionHint: op.resolutionHint,
						command: op.command,
						canRetry: rowActionable,
						canSkip: rowActionable,
					},
					onEmit: {
						RequestedRetry: () => FormActionsSectionMessage.RequestedRetryOperationRow({ id: op.id }),
						RequestedSkip: () => FormActionsSectionMessage.RequestedSkipOperationRow({ id: op.id }),
					},
				}),
				hasError &&
					isCreateTaskOp &&
					h.div.class('flex gap-2 pb-2 pl-2').children(
						Button(h, { type: 'button', variant: 'outline', size: 'sm', class: 'text-xs h-7' })
							.on('click', () => FormActionsSectionMessage.ClickedRetryCreateTask())
							.children('Retry'),
						Button(h, { type: 'button', variant: 'outline', size: 'sm', class: 'text-xs h-7' })
							.on('click', () => FormActionsSectionMessage.ClickedSkipCreateTask({ id: op.id }))
							.children('Skip'),
					),
				// Workspace setup failure actions
				hasError &&
					isWorkspaceSetupOp &&
					h.div.class('flex gap-2 pb-2 pl-2').children(
						Button(h, { type: 'button', variant: 'outline', size: 'sm', class: 'text-xs h-7' })
							.on('click', () => FormActionsSectionMessage.ClickedRetryWorkspaceOperation({ id: op.id }))
							.children('Retry'),
						Button(h, { type: 'button', variant: 'outline', size: 'sm', class: 'text-xs h-7' })
							.on('click', () => FormActionsSectionMessage.ClickedProceedAnywayOperation({ id: op.id }))
							.children('Proceed Anyway'),
						Button(h, {
							type: 'button',
							variant: 'outline',
							size: 'sm',
							class: 'text-xs h-7 text-destructive border-destructive/30 hover:bg-destructive/10',
						})
							.on('click', () => FormActionsSectionMessage.ClickedRemoveAllOperation({ id: op.id }))
							.children('Remove All Worktrees'),
					),
				// Other workspace errors
				hasError &&
					isWorkspaceOp &&
					!isWorkspaceSetupOp &&
					h.div.class('flex gap-2 pb-2 pl-2').children(
						Button(h, { type: 'button', variant: 'outline', size: 'sm', class: 'text-xs h-7' })
							.on('click', () => FormActionsSectionMessage.ClickedReset())
							.children('Reset'),
					),
			)
		}

		const sections = SECTION_TITLES.map((section) => ({
			...section,
			operations: operations.filter((op) => scopeOf(op) === section.key),
		})).filter((section) => section.operations.length > 0)

		// Inline operations progress during submit.
		const progress =
			operations.length === 0
				? null
				: Card(h, { class: 'mt-4 scroll-mt-4' })
						.onMount(ScrollProgressCardIntoView())
						.children(
							CardHeader(h, { class: 'pt-4 pb-0' }).children(
								h.div
									.class('flex items-center justify-between gap-3')
									.children(
										CardTitle(h, { class: 'text-sm' }).children('Setting up task'),
										h.div
											.class('flex items-center gap-2 text-xs font-medium text-muted-foreground')
											.children(
												h.span
													.class('relative flex size-2')
													.children(
														h.span.class(
															'absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-40',
														),
														h.span.class(
															'relative inline-flex size-2 rounded-full bg-current',
														),
													),
												'Stay on this page',
											),
									),
								h.p
									.class('pt-1 text-xs text-muted-foreground')
									.children('Task setup is running. Keep this page open until the steps finish.'),
							),
							CardContent(h, { class: 'space-y-4 pb-4' }).children(
								sections.map((section) =>
									h.div
										.key(section.key)
										.class('space-y-2')
										.children(
											h.p
												.class(
													'text-xs font-medium uppercase tracking-wider text-muted-foreground',
												)
												.children(section.title),
											h.div
												.class('space-y-0 divide-y border rounded-md px-4')
												.children(section.operations.map(operationRow)),
										),
								),
								showSkipToTask &&
									h.div.class('pt-2').children(
										Button(h, {
											type: 'button',
											variant: 'link',
											size: 'sm',
											class: 'text-muted-foreground p-0 h-auto',
										})
											.on('click', () => FormActionsSectionMessage.ClickedSkipToTask())
											.children('Skip to Task ->'),
									),
							),
						)

		return h.div.class('contents').children(
			// Host warning
			!hostAvailable &&
				h.div
					.class('flex items-center gap-2 text-sm text-destructive')
					.children(
						h.span.children('No hosts available. Please start a daemon first.'),
						canLaunch &&
							LaunchDaemonEntryPoint(h, { variant: 'link' }).on('click', () =>
								FormActionsSectionMessage.ClickedLaunchDaemonEntryPoint(),
							),
					),

			// Actions
			creationBlockedReason &&
				h.p.class('text-right text-xs text-muted-foreground').children(creationBlockedReason),
			h.div.class('flex justify-end gap-2 pt-4').children(
				Button(h, { type: 'button', variant: 'secondary' })
					.disabled(isSubmitting)
					.on('click', () => FormActionsSectionMessage.ClickedCancel())
					.children('Cancel', KeyboardShortcut(h, { class: 'ml-2' }).children('Esc')),
				Button(h)
					.disabled(submitDisabled)
					.on('click', () => FormActionsSectionMessage.ClickedSubmit())
					.children(
						isSubmitting ? 'Creating...' : 'Create Task',
						KeyboardShortcut(h, { class: 'ml-2' }).children('⌘+Enter'),
					),
			),

			progress,

			LaunchDaemonModal(h, {
				props: { open: model.launchModalOpen, state: launchState, canLaunch, isRunning },
				onEmit: {
					ChangedOpen: ({ open }) => FormActionsSectionMessage.RequestedOpenChangeLaunchModal({ open }),
					Launched: () => FormActionsSectionMessage.RequestedLaunchDaemon(),
					Reset: () => FormActionsSectionMessage.RequestedResetLaunchDaemon(),
				},
			}),
		)
	},
})
