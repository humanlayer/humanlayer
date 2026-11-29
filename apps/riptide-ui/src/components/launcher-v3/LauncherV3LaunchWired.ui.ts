import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { applyOptimisticTaskDraftLaunch } from '@/actions/tasks'
import { RepositorySourceSetupDialogWired } from '@/components/RepositorySourceSetupDialog.ui'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { readApi, readQueryClient } from '@/effect-ui/query.ui'
import { navigate, readRouter } from '@/effect-ui/router.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { setLastTaskLauncherWorkingDir } from '@/lib/preferences'
import { missingRepositorySources } from '@/lib/repository-sources'
import type { LauncherV3DraftPersistence } from '@/modules/launcher-v3/launcher-v3-drafts'
import type { LauncherV3Command } from '@/modules/launcher-v3/launcher-v3-form'
import { persistLauncherAgentDefaults } from '@/modules/launcher-v3/persist-agent-defaults'

import type { LauncherV3DraftController, LauncherV3DraftLifecycle } from './drafts/useLauncherV3DraftController'
import { createLauncherV3DraftController } from './drafts/useLauncherV3DraftController.ui'
import { LauncherV3Form, LauncherV3FormProps } from './LauncherV3Form.ui'
import type { LauncherV3Operations } from './progress/LauncherProgress'
import { type AdapterState, IDLE_STATE, type LauncherV3LaunchAdapterDependencies } from './useLauncherV3LaunchAdapter'
import {
	createLauncherV3LaunchAdapter,
	type LauncherV3LaunchAdapter,
	launcherV3LaunchAdapterAttachedStream,
	launcherV3LaunchProgressStream,
} from './useLauncherV3LaunchAdapter.ui'

const LAST_USED_HOST_KEY = 'riptide:lastUsedHostId'

// `useLocalStorage`'s setter: a JSON value, announced as a `storage` event so every reader follows.
const rememberLastUsedHostId = (hostId: string) => {
	try {
		const raw = JSON.stringify(hostId)
		window.localStorage.setItem(LAST_USED_HOST_KEY, raw)
		window.dispatchEvent(new StorageEvent('storage', { key: LAST_USED_HOST_KEY, newValue: raw }))
	} catch {
		// Storage is blocked; there is nothing to persist.
	}
}

const rememberSuccessfulLaunch = (command: LauncherV3Command): void => {
	if (!command.project && command.directory) {
		setLastTaskLauncherWorkingDir(command.hostId, command.directory)
	}
	rememberLastUsedHostId(command.hostId)
	const settings = useSettingsStore.getState()
	settings.setLauncherV3PermissionsMode(command.permissionsMode)
	settings.setLauncherV3Workflow(command.workflowType, command.autoAdvance)
	persistLauncherAgentDefaults({
		agent: command.agent,
		provider: command.provider,
		model: command.model,
		effort: command.effort ?? null,
		fastMode: command.fastMode,
	})
}

// What `useSyncInternal()` gave the hook; the dependencies read the bridges when they run, so they follow the latest values.
const readConfirmTx = () => {
	const syncInternal = readBridge(SyncInternalBridge)
	if (syncInternal === null) {
		throw new Error('Sync is not ready')
	}
	return syncInternal.confirmTx
}

// The command the adapter wants the repository sources dialog for: a value with subscribers, set by the adapter's
// callback and cleared when the dialog ends.
interface RepositorySourceRequest {
	readonly read: () => LauncherV3Command | null
	readonly set: (command: LauncherV3Command | null) => void
	readonly subscribe: (changed: () => void) => () => void
}

const createRepositorySourceRequest = (): RepositorySourceRequest => {
	let current: LauncherV3Command | null = null
	const listeners = new Set<() => void>()
	return {
		read: () => current,
		set: (command) => {
			if (Object.is(command, current)) {
				return
			}
			current = command
			for (const listener of listeners) {
				listener()
			}
		},
		subscribe: (changed) => {
			listeners.add(changed)
			return () => {
				listeners.delete(changed)
			}
		},
	}
}

const launchDependencies = (
	draftLifecycle: LauncherV3DraftLifecycle,
	request: RepositorySourceRequest,
): LauncherV3LaunchAdapterDependencies => ({
	draftLifecycle,
	repositorySourcesMissing: async (command) => {
		if (!command.project) {
			return false
		}
		try {
			const data = await readQueryClient().fetchQuery(
				readApi().queryClient.projects.v2.repositorySources.get.queryOptions({
					input: { projectId: command.project.projectId, hostId: command.hostId },
				}),
			)
			return missingRepositorySources(data.sources).length > 0
		} catch {
			// The create procedure repeats this check authoritatively. A failed preflight
			// should not turn a transient read failure into a permanent launch blocker.
			return false
		}
	},
	onRepositorySourcesRequired: request.set,
	tasks: {
		launchDraft: (input) => readApi().client.tasks.launchDraft(input),
		createV2: (input) => readApi().client.tasks.v2.create(input),
		waitForTask: async (_id, transactionId) => readConfirmTx().tasks(transactionId),
		waitForSession: async (_id, transactionId) => readConfirmTx().sessions(transactionId),
	},
	success: {
		applyOptimisticLaunch: (_command, result, confirmation) => {
			const sync = readBridge(SyncBridge)
			if (sync !== null && result.task && result.firstSession) {
				applyOptimisticTaskDraftLaunch({
					tasksCollection: sync.tasksCollection,
					sessionsCollection: sync.sessionsCollection,
					eventsCollection: sync.eventsCollection,
					task: result.task,
					firstSession: result.firstSession,
					confirmation,
				})
			}
		},
		rememberLaunch: rememberSuccessfulLaunch,
		navigate: (target) => readRouter().navigate(target),
	},
})

export const LauncherV3LaunchWiredProps = Schema.Struct({
	initialDraftId: Schema.optional(Schema.String),
	draftPersistence: opaque<LauncherV3DraftPersistence>(),
	// The form's own props that the wired launcher passes through.
	defaultValues: LauncherV3FormProps.fields.defaultValues,
	disabled: LauncherV3FormProps.fields.disabled,
})

const LauncherV3LaunchWiredMessage = UiSchema.TaggedEnum({
	ChangedLaunchProgress: { progress: opaque<AdapterState>() },
	ChangedRepositorySourceRequest: { command: Schema.NullOr(opaque<LauncherV3Command>()) },
	RequestedBackFromForm: {},
	CancelledRepositorySources: {},
	SavedRepositorySources: {},
})
const Msg = LauncherV3LaunchWiredMessage

const SubmitLaunch = Command.make(
	'app/launcherV3/SubmitLaunch',
	{ args: { adapter: opaque<LauncherV3LaunchAdapter>(), command: opaque<LauncherV3Command>() } },
	({ adapter, command }) =>
		Effect.tryPromise(() => adapter.onSubmit(command)).pipe(Effect.ignore, Effect.as(Component.noop)),
)

const ClearRepositorySourceRequest = Command.make(
	'app/launcherV3/ClearRepositorySourceRequest',
	{ args: { request: opaque<RepositorySourceRequest>() } },
	({ request }) => Effect.sync(() => request.set(null)).pipe(Effect.as(Component.noop)),
)

const GoBackToTasks = Command.make('app/launcherV3/GoBackToTasks', {}, () =>
	navigate({ to: '/sessions', search: { tab: 'tasks' } }).pipe(Effect.as(Component.noop)),
)

// The launcher's form wired to the task launch: the draft controller, the launch loop with its recovery, and the
// repository sources dialog a launch may need. `defaultValues` are read when the launcher starts: re-key it to start over.
// Draw it as `LauncherV3LaunchWired(h, { key, props: { initialDraftId?, draftPersistence, defaultValues?, disabled? } })`.
export const LauncherV3LaunchWired = Html.component({
	name: 'LauncherV3LaunchWired',
	props: LauncherV3LaunchWiredProps,
	model: Schema.Struct({
		draftController: opaque<LauncherV3DraftController>(),
		adapter: opaque<LauncherV3LaunchAdapter>(),
		request: opaque<RepositorySourceRequest>(),
		progress: opaque<AdapterState>(),
		pendingRepositorySourceCommand: Schema.NullOr(opaque<LauncherV3Command>()),
	}),
	message: LauncherV3LaunchWiredMessage,
	restore: false,
}).make({
	init: ({ props }) => {
		const draftController = createLauncherV3DraftController({
			initialDraftId: props.initialDraftId,
			initialUploadBound: Boolean(props.defaultValues?.attachments?.length),
			persistence: props.draftPersistence,
		})
		const request = createRepositorySourceRequest()
		return {
			draftController,
			adapter: createLauncherV3LaunchAdapter(launchDependencies(draftController.lifecycle, request)),
			request,
			progress: IDLE_STATE,
			pendingRepositorySourceCommand: null,
		}
	},
	update: {
		ChangedLaunchProgress: ($, { progress }) => $.evolve({ progress }),
		ChangedRepositorySourceRequest: ($, { command }) => $.evolve({ pendingRepositorySourceCommand: command }),
		RequestedBackFromForm: ($) => $.run(GoBackToTasks.make()),
		CancelledRepositorySources: ($) =>
			$.evolve({ pendingRepositorySourceCommand: null }).run(
				ClearRepositorySourceRequest.make({ request: $.model.request }),
			),
		SavedRepositorySources: ($) => {
			const command = $.model.pendingRepositorySourceCommand
			if (command === null) {
				return $.model
			}
			return $.evolve({ pendingRepositorySourceCommand: null })
				.run(ClearRepositorySourceRequest.make({ request: $.model.request }))
				.run(SubmitLaunch.make({ adapter: $.model.adapter, command }))
		},
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'launch-progress',
			launcherV3LaunchProgressStream(model.adapter).pipe(
				Stream.map((progress) => Msg.ChangedLaunchProgress({ progress })),
			),
		),
		// A launch request in flight when the launcher unmounts still reaches the server.
		Subscription.make('launch-attached', launcherV3LaunchAdapterAttachedStream(model.adapter)),
		Subscription.make(
			'repository-sources-required',
			storeStream({ subscribe: model.request.subscribe, read: model.request.read }).pipe(
				Stream.map((command) => Msg.ChangedRepositorySourceRequest({ command })),
			),
		),
	],
	view: (h, model) => {
		const { adapter, draftController, progress, pendingRepositorySourceCommand: pending } = model
		const operations: LauncherV3Operations = {
			steps: progress.steps,
			recovery: progress.recovery,
			onRetry: adapter.onRetry,
			onSkip: adapter.onSkip,
			onReset: adapter.onReset,
		}
		return LauncherV3Form(h, {
			props: {
				defaultValues: h.props.defaultValues,
				onSubmit: adapter.onSubmit,
				operations,
				disabled: h.props.disabled,
				getPresignedUploadUrl: (input) => readApi().client.uploads.v2.getPresignedUrl(input),
				draftController,
			},
			onEmit: { RequestedBack: () => Msg.RequestedBackFromForm() },
			slots: {
				overlays: pending?.project
					? [
							RepositorySourceSetupDialogWired(h, {
								key: `${pending.project.projectId}:${pending.hostId}`,
								props: {
									project: {
										id: pending.project.projectId,
										repositories: pending.project.repositories,
									},
									hostId: pending.hostId,
									mode: 'launch',
								},
								onEmit: {
									Cancelled: () => Msg.CancelledRepositorySources(),
									Saved: () => Msg.SavedRepositorySources(),
								},
							}),
						]
					: [],
			},
		})
	},
})
