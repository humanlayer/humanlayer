import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ProjectV2 } from '@humanlayer/riptide-api-contract/api/projects-v2/schemas'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { formFieldSubmitHotkeyStream } from '@/hooks/hotkeys/useFormFieldSubmitHotkey.ui'
import { useLocalDaemonLaunchStore } from '@/hooks/stores/localDaemonLaunchStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { localHostIdStream, readLocalHostIdState } from '@/hooks/use-colocated.ui'
import { hostAliasesStream } from '@/hooks/use-host-aliases.ui'
import { ViewportFileDrop } from '@/hooks/useViewportFileDrop.ui'
import { formatShortcut, resolveKeybindingDisplay } from '@/hotkeysCatalog'
import { hostStatsClockStream } from '@/lib/host-stats.ui'
import { createUniqueUploadFileNames } from '@/lib/unique-upload-file-names'
import {
	createLauncherV3DefaultValues,
	getLaunchReadiness,
	type LauncherV3Command,
	type LauncherV3FormAttachment,
	type LauncherV3FormValues,
	type LauncherV3LaunchBlocker,
	refreshHostLaunchBlocker,
	toLaunchCommand,
} from '@/modules/launcher-v3/launcher-v3-form'
import { workspaceForLaunch } from '@/modules/launcher-v3/launcher-v3-workspace'

import { LauncherSuggestionChipsWired } from './chips/LauncherSuggestionChipsWired.ui'
import { LauncherAgentControlWired } from './controls/LauncherAgentControlWired.ui'
import { LauncherAutoAdvanceControl } from './controls/LauncherAutoAdvanceControlWired.ui'
import { LauncherDirectoryControlWired } from './controls/LauncherDirectoryControlWired.ui'
import { LauncherHostControlWired } from './controls/LauncherHostControlWired.ui'
import { LauncherHostPressureNoticeWired } from './controls/LauncherHostPressureNoticeWired.ui'
import { LauncherHostStateNoticeWired, PENDING_HOST_READ } from './controls/LauncherHostStateNoticeWired.ui'
import { LauncherPermissionControlWired } from './controls/LauncherPermissionControlWired.ui'
import { LauncherWorkflowControl } from './controls/LauncherWorkflowControlWired.ui'
import {
	launcherV3PreferenceKey,
	launcherV3RememberedSelectionStream,
	LauncherWorkspaceDrawerWired,
	launcherV3WorkspaceSnapshotStream,
	LauncherWorktreeTimingControlWired,
	resolveLauncherV3Workspace,
	type LauncherV3WorkspaceSnapshot,
} from './controls/LauncherWorktreeTimingControlWired.ui'
import {
	type LauncherSelectedHostRead,
	launcherSelectedHostStream,
	localDaemonLaunchPhaseStream,
	resolveLauncherSelectedHost,
} from './controls/useLauncherSelectedHost.ui'
import {
	launcherV3ProjectQueryStream,
	launcherV3ProjectSourcesStream,
	launcherV3ProjectsV2EnabledStream,
	LauncherProjectDrawerWired,
	type LauncherV3ProjectInput,
	resolveLauncherV3Project,
} from './controls/useLauncherV3Project.ui'
import { CreateProjectDialog } from './CreateProjectDialog.ui'
import { LauncherRecentDraftsWired } from './drafts/LauncherRecentDraftsWired.ui'
import type { LauncherV3DraftController } from './drafts/useLauncherV3DraftController.ui'
import { LauncherIdentityWired } from './identity/LauncherIdentityWired.ui'
import { LauncherTrayView, LauncherV3Status, LauncherV3Submit, LauncherV3View } from './LauncherV3View.ui'
import type { LauncherV3Operations } from './progress/LauncherProgress.shared'
import { LauncherProgressWired } from './progress/LauncherProgressWired.ui'
import { LauncherAttachmentChipsWired } from './prompt/LauncherAttachmentChipsWired.ui'
import { LauncherAttachmentControlWired } from './prompt/LauncherAttachmentControlWired.ui'
import { LauncherPromptWired } from './prompt/LauncherPromptWired.ui'
import { LauncherWorkflowGraphWired } from './workflow/LauncherWorkflowGraphWired.ui'

const MAX_UPLOAD_SIZE_BYTES = 50 * 1024 * 1024

async function computeSha256(file: File): Promise<string> {
	const hashBuffer = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
	return Array.from(new Uint8Array(hashBuffer), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

type Values = LauncherV3FormValues
type SendMessageKeybinding = ReturnType<typeof useSettingsStore.getState>['sendMessageKeybinding']
type HostAlias = { readonly hostId: string; readonly displayName: string }

interface LauncherV3FormReactProps {
	defaultValues?: Partial<LauncherV3FormValues>
	onSubmit: (command: LauncherV3Command) => void | Promise<void>
	operations: LauncherV3Operations
	onBack: () => void
	disabled?: boolean
	getPresignedUploadUrl: (input: {
		taskId: string
		fileName: string
		contentType: string
	}) => Promise<{ uploadUrl: string }>
	draftController: LauncherV3DraftController
}

// `LauncherV3FormReactProps`, with its callbacks as opaque values the Commands call: the latest props are read when a Command is issued.
export const LauncherV3FormProps = Schema.Struct({
	defaultValues: opaque<LauncherV3FormReactProps['defaultValues']>(),
	onSubmit: opaque<LauncherV3FormReactProps['onSubmit']>(),
	operations: opaque<LauncherV3Operations>(),
	disabled: Schema.optional(Schema.Boolean),
	getPresignedUploadUrl: opaque<LauncherV3FormReactProps['getPresignedUploadUrl']>(),
	draftController: opaque<LauncherV3DraftController>(),
})

// `useForm`'s values and `formState.isSubmitting` (`submitInFlight`), the component's own `useState`s, and what the hooks of its children read.
export const LauncherV3FormModel = Schema.Struct({
	values: opaque<Values>(),
	// The form's default values: what the recent drafts compare against.
	baseline: opaque<Values>(),
	uploadingFileNames: Schema.Array(Schema.String),
	submitInFlight: Schema.Boolean,
	blockedReason: Schema.NullOr(opaque<LauncherV3LaunchBlocker>()),
	waitingForIdentity: Schema.Boolean,
	projectCreateOpen: Schema.Boolean,
	// `useLauncherSelectedHost(control)`.
	userId: Schema.NullOr(Schema.String),
	hostRead: opaque<LauncherSelectedHostRead>(),
	aliases: opaque<ReadonlyArray<HostAlias> | undefined>(),
	localHostId: Schema.NullOr(Schema.String),
	localPhase: opaque<Parameters<typeof resolveLauncherSelectedHost>[0]['localPhase']>(),
	nowMs: Schema.Number,
	// `useLauncherV3Project(control)`.
	projectsV2Enabled: Schema.Boolean,
	projectData: opaque<LauncherV3ProjectInput['project']['data']>(),
	projectError: Schema.NullOr(opaque<Error>()),
	projectSources: opaque<LauncherV3ProjectInput['sources']>(),
	// `useLauncherV3Workspace(control)`.
	workspaceSnapshot: opaque<LauncherV3WorkspaceSnapshot | undefined>(),
	rememberedSelection: opaque<Parameters<typeof resolveLauncherV3Workspace>[0]['rememberedSelection']>(),
	sendMessageKeybinding: opaque<SendMessageKeybinding>(),
})

const Files = Schema.Array(Schema.instanceOf(File))
const Attachment = opaque<LauncherV3FormAttachment>()

export const LauncherV3FormMessage = UiSchema.TaggedEnum({
	ChangedUser: { userId: Schema.NullOr(Schema.String) },
	ChangedHost: { read: opaque<LauncherSelectedHostRead>() },
	ChangedHostAliases: { aliases: opaque<ReadonlyArray<HostAlias> | undefined>() },
	ChangedLocalHostId: { localHostId: Schema.NullOr(Schema.String) },
	ChangedLocalDaemonLaunchPhase: {
		phase: opaque<Parameters<typeof resolveLauncherSelectedHost>[0]['localPhase']>(),
	},
	ChangedHostStatsClock: { nowMs: Schema.Number },
	ChangedProjectsV2Enabled: { enabled: Schema.Boolean },
	ChangedProjectQuery: {
		data: opaque<LauncherV3ProjectInput['project']['data']>(),
		error: Schema.NullOr(opaque<Error>()),
	},
	ChangedProjectSources: { sources: opaque<LauncherV3ProjectInput['sources']>() },
	ChangedWorkspaceSnapshot: { snapshot: opaque<LauncherV3WorkspaceSnapshot | undefined>() },
	ChangedRememberedSelection: {
		selection: opaque<Parameters<typeof resolveLauncherV3Workspace>[0]['rememberedSelection']>(),
	},
	ChangedSendMessageKeybinding: { keybinding: opaque<SendMessageKeybinding>() },
	// The identity line.
	UpdatedTitle: { value: Schema.String },
	UpdatedSlug: { value: Schema.String },
	GeneratedIdentity: {},
	// The prompt.
	ChangedPrompt: { value: opaque<Values['prompt']>() },
	RequestedAddFiles: { files: Files },
	RequestedSubmit: {},
	PressedEscape: {},
	CompletedHandleEscape: { blurred: Schema.Boolean },
	// The attachments.
	AttachedTicket: { ticket: opaque<NonNullable<Values['ticket']>>() },
	ClearedTicket: {},
	ChangedAttachments: { attachments: Schema.Array(Attachment) },
	SucceededUploadFile: { attachment: Attachment },
	FailedUploadFile: { fileName: Schema.String },
	// The agent.
	ChangedAgent: { agent: opaque<Values['agent']>() },
	ChangedProvider: { provider: opaque<Values['provider']>() },
	ChangedModel: { model: Schema.String },
	ChangedEffort: { effort: Schema.NullOr(Schema.String) },
	ChangedFastMode: { enabled: Schema.Boolean },
	ChangedPermissionsMode: { mode: opaque<Values['permissionsMode']>() },
	// The tray.
	PickedHost: { hostId: Schema.String },
	PickedAlternativeHost: { hostId: Schema.String },
	ChangedDirectorySelection: {},
	ChangedDirectory: { directory: Schema.String },
	ChangedProjectSelection: { projectId: Schema.String },
	RequestedCreateProject: {},
	ChangedWorktreeTiming: { timing: opaque<Values['worktreeTiming']>() },
	ChangedExcludedRepositories: { localPaths: Schema.Array(Schema.String) },
	ChangedDefaultRepository: { localPath: Schema.NullOr(Schema.String) },
	PickedProjectDefaultRepository: { repositoryIdentity: Schema.String },
	SelectedWorkflow: { workflowType: opaque<Values['workflowType']>(), autoAdvance: Schema.Boolean },
	RequestedRevealGraph: {},
	ToggledAutoAdvance: { next: Schema.Boolean },
	// The dialogs and the rest of the page.
	RequestedCloseCreateProjectDialog: {},
	CreatedProject: { project: opaque<ProjectV2>() },
	RequestedResetForm: { values: opaque<Values>() },
	ClickedRetry: {},
	ClickedSkip: {},
	ClickedReset: {},
	CompletedLaunch: {},
})
type Model = typeof LauncherV3FormModel.Type
const Msg = LauncherV3FormMessage

export const LauncherV3FormEvents = UiSchema.TaggedEnum({
	RequestedBack: {},
})

// `await onSubmit(command)` and its `finally`: a failed launch ends the same way, the seam reports it.
const LaunchTask = Command.make(
	'app/launcherV3/LaunchTask',
	{ args: { command: opaque<LauncherV3Command>(), onSubmit: opaque<LauncherV3FormReactProps['onSubmit']>() } },
	({ command, onSubmit }) =>
		Effect.tryPromise(async () => onSubmit(command)).pipe(Effect.ignore, Effect.as(Msg.CompletedLaunch())),
)

const ToastAttachError = Command.make(
	'app/launcherV3/ToastAttachError',
	{ args: { fileName: Schema.String, description: Schema.String } },
	({ fileName, description }) =>
		Effect.sync(() => toast.error(`Could not attach ${fileName}`, { description })).pipe(Effect.as(Component.noop)),
)

// The upload of one file: hash it, ask for the URL of the draft's task, put it there.
const UploadFile = Command.make(
	'app/launcherV3/UploadFile',
	{
		args: {
			file: opaque<File>(),
			fileName: Schema.String,
			bindUploadsToActiveId: opaque<() => string>(),
			getPresignedUploadUrl: opaque<LauncherV3FormReactProps['getPresignedUploadUrl']>(),
		},
	},
	({ file, fileName, bindUploadsToActiveId, getPresignedUploadUrl }) =>
		Effect.tryPromise({
			try: async () => {
				const contentType = file.type || 'application/octet-stream'
				const contentHash = await computeSha256(file)
				const taskId = bindUploadsToActiveId()
				const { uploadUrl } = await getPresignedUploadUrl({ taskId, fileName, contentType })
				const response = await fetch(uploadUrl, {
					method: 'PUT',
					body: file,
					headers: { 'Content-Type': contentType },
				})
				if (!response.ok) {
					throw new Error(`Upload rejected with ${response.status} ${response.statusText}`)
				}
				return { fileName, contentType, fileSizeBytes: file.size, contentHash }
			},
			catch: (error) => (error instanceof Error ? error.message : 'Upload failed'),
		}).pipe(
			Effect.tapError((description) =>
				Effect.sync(() => toast.error(`Could not attach ${fileName}`, { description })),
			),
			Effect.match({
				onSuccess: (attachment) => Msg.SucceededUploadFile({ attachment }),
				onFailure: () => Msg.FailedUploadFile({ fileName }),
			}),
		),
)

// The Escape key: blur what has focus, or leave the page when nothing has.
const HandleEscape = Command.make('app/launcherV3/HandleEscape', {}, () =>
	Effect.sync(() => {
		const activeElement = document.activeElement
		if (activeElement instanceof HTMLElement && activeElement !== document.body) {
			activeElement.blur()
			return Msg.CompletedHandleEscape({ blurred: true })
		}
		return Msg.CompletedHandleEscape({ blurred: false })
	}),
)

// `onGeneratedIdentity` while a launch waited for the title and slug: submit once the new values are in the Model.
const SubmitAfterIdentity = Command.make('app/launcherV3/SubmitAfterIdentity', {}, () =>
	Effect.succeed(Msg.RequestedSubmit()),
)

const RetryLaunch = Command.make(
	'app/launcherV3/RetryLaunch',
	{ args: { onRetry: opaque<() => void>() } },
	({ onRetry }) => Effect.sync(onRetry).pipe(Effect.as(Component.noop)),
)
const SkipLaunch = Command.make('app/launcherV3/SkipLaunch', { args: { onSkip: opaque<() => void>() } }, ({ onSkip }) =>
	Effect.sync(onSkip).pipe(Effect.as(Component.noop)),
)
const ResetLaunch = Command.make(
	'app/launcherV3/ResetLaunch',
	{ args: { onReset: opaque<() => void>() } },
	({ onReset }) => Effect.sync(onReset).pipe(Effect.as(Component.noop)),
)

const withValues = (patch: Partial<Values>) => ({ values: (values: Values): Values => ({ ...values, ...patch }) })

// What the host-clearing controls do before they set `hostId` or `directory`.
const CLEARED_REPOSITORY_SELECTION: Partial<Values> = {
	excludedRepositoryLocalPaths: [],
	defaultLaunchRepositoryLocalPath: null,
}

const selectedHostOf = (model: Model) =>
	resolveLauncherSelectedHost({
		hostId: model.values.hostId,
		hostRead: model.hostRead,
		aliases: model.aliases,
		localHostId: model.localHostId,
		localPhase: model.localPhase,
		nowMs: model.nowMs,
	})

const projectOf = (model: Model) =>
	resolveLauncherV3Project({
		projectId: model.values.projectId,
		hostId: model.values.hostId,
		slug: model.values.slug,
		defaultRepositoryIdentity: model.values.projectDefaultRepositoryIdentity,
		enabled: model.projectsV2Enabled,
		project: { data: model.projectData, error: model.projectError },
		sources: model.projectSources,
	})

const workspaceOf = (model: Model) =>
	resolveLauncherV3Workspace({
		directory: model.values.directory,
		hostId: model.values.hostId,
		slug: model.values.slug,
		timing: model.values.worktreeTiming,
		excluded: model.values.excludedRepositoryLocalPaths,
		defaultRepository: model.values.defaultLaunchRepositoryLocalPath,
		localHostId: model.localHostId,
		rememberedSelection: model.rememberedSelection,
		snapshot: model.workspaceSnapshot,
	})

const TRAY_KEYS_WITH_WORKTREE = [
	'attachments',
	'permission',
	'host',
	'directory',
	'worktree',
	'workflow',
	'auto-advance',
	'submit',
]
const TRAY_KEYS_WITHOUT_WORKTREE = TRAY_KEYS_WITH_WORKTREE.filter((key) => key !== 'worktree')

/**
 * The Launcher V3 form: the composer, its controls, the recent drafts and the launch. Draw it as
 * `LauncherV3Form(h, { props: { defaultValues, onSubmit, operations, disabled?, getPresignedUploadUrl, draftController },
 * onEmit: { RequestedBack } })`. React's `react-hook-form` state is the Model's `values`; every control reports a change as an
 * event and this component decides what it means for the other fields.
 */
export const LauncherV3Form = Html.component({
	name: 'LauncherV3Form',
	props: LauncherV3FormProps,
	model: LauncherV3FormModel,
	message: LauncherV3FormMessage,
	events: LauncherV3FormEvents,
	// The caller's top-layer dialogs (the repository sources dialog of `LauncherV3LaunchWired`); drawn after the form's own.
	slots: ['overlays'],
	restore: false,
}).make({
	init: ({ props }) => {
		const baseline = createLauncherV3DefaultValues(props.defaultValues)
		return {
			values: baseline,
			baseline,
			uploadingFileNames: [],
			submitInFlight: false,
			blockedReason: null,
			waitingForIdentity: false,
			projectCreateOpen: false,
			userId: hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null,
			hostRead: PENDING_HOST_READ,
			aliases: undefined,
			localHostId: readLocalHostIdState().localHostId,
			localPhase: useLocalDaemonLaunchStore.getState().phase,
			// The hook's `initialData`.
			nowMs: Date.now(),
			projectsV2Enabled: useSettingsStore.getState().projectsV2Enabled,
			projectData: undefined,
			projectError: null,
			projectSources: undefined,
			workspaceSnapshot: undefined,
			rememberedSelection: null,
			sendMessageKeybinding: useSettingsStore.getState().sendMessageKeybinding,
		}
	},
	update: {
		ChangedUser: ($, { userId }) => $.evolve({ userId }),
		ChangedHost: ($, { read }) => $.evolve({ hostRead: read }),
		ChangedHostAliases: ($, { aliases }) => $.evolve({ aliases }),
		ChangedLocalHostId: ($, { localHostId }) => $.evolve({ localHostId }),
		ChangedLocalDaemonLaunchPhase: ($, { phase }) => $.evolve({ localPhase: phase }),
		ChangedHostStatsClock: ($, { nowMs }) => $.evolve({ nowMs }),
		ChangedProjectsV2Enabled: ($, { enabled }) => $.evolve({ projectsV2Enabled: enabled }),
		ChangedProjectQuery: ($, { data, error }) => $.evolve({ projectData: data, projectError: error }),
		ChangedProjectSources: ($, { sources }) => $.evolve({ projectSources: sources }),
		ChangedWorkspaceSnapshot: ($, { snapshot }) => $.evolve({ workspaceSnapshot: snapshot }),
		ChangedRememberedSelection: ($, { selection }) => $.evolve({ rememberedSelection: selection }),
		ChangedSendMessageKeybinding: ($, { keybinding }) => $.evolve({ sendMessageKeybinding: keybinding }),
		UpdatedTitle: ($, { value }) => $.evolve(withValues({ title: value })),
		UpdatedSlug: ($, { value }) => $.evolve(withValues({ slug: value })),
		// `onGeneratedIdentity`: a launch waited for the title and slug.
		GeneratedIdentity: ($) => ($.model.waitingForIdentity ? $.run(SubmitAfterIdentity.make({})) : $.model),
		ChangedPrompt: ($, { value }) => $.evolve(withValues({ prompt: value })),
		RequestedSubmit: ($) => {
			const { model } = $
			const { values } = model
			if ($.props.disabled === true || model.submitInFlight || model.uploadingFileNames.length > 0) {
				return model
			}
			const readiness = getLaunchReadiness(values, selectedHostOf(model))
			if (!readiness.canLaunch) {
				return $.evolve({
					waitingForIdentity:
						readiness.blockedReason.code === 'no-title' || readiness.blockedReason.code === 'no-slug',
					blockedReason: readiness.blockedReason,
				})
			}
			const projectProjection = projectOf(model).projectForTaskSlug(values.slug)
			if (projectProjection.kind === 'blocked') {
				return $.evolve({ blockedReason: { code: 'no-directory', label: projectProjection.reason.message } })
			}
			const workspaceProjection =
				projectProjection.kind === 'ready'
					? { kind: 'not-now' as const }
					: workspaceOf(model).projectForTaskSlug(values.slug)
			if (workspaceProjection.kind === 'blocked') {
				return $.evolve({ blockedReason: { code: 'no-directory', label: workspaceProjection.reason.message } })
			}
			const launchTarget =
				projectProjection.kind === 'ready'
					? { kind: 'project' as const, project: projectProjection.project }
					: workspaceForLaunch(workspaceProjection)
			return $.evolve({ waitingForIdentity: false, submitInFlight: true, blockedReason: null }).run(
				LaunchTask.make({ command: toLaunchCommand(values, launchTarget), onSubmit: $.props.onSubmit }),
			)
		},
		CompletedLaunch: ($) => $.evolve({ submitInFlight: false }),
		RequestedAddFiles: ($, { files }) => {
			const { model } = $
			const unavailableNames = [
				...model.values.attachments.map((attachment) => attachment.fileName),
				...model.uploadingFileNames,
			]
			const uniqueNames = createUniqueUploadFileNames(
				files.map((file) => file.name),
				unavailableNames,
			)
			const accepted: Array<{ readonly file: File; readonly fileName: string }> = []
			let step = $.evolve({})
			for (const [index, file] of files.entries()) {
				const fileName = uniqueNames[index]
				if (!fileName) {
					continue
				}
				if (file.size > MAX_UPLOAD_SIZE_BYTES) {
					step = step.run(
						ToastAttachError.make({ fileName, description: 'File exceeds the 50 MiB upload limit' }),
					)
					continue
				}
				accepted.push({ file, fileName })
			}
			const { lifecycle } = $.props.draftController
			return accepted.reduce(
				(next, { file, fileName }) =>
					next.evolve({ uploadingFileNames: (names) => [...names, fileName] }).run(
						UploadFile.make({
							file,
							fileName,
							bindUploadsToActiveId: () => lifecycle.bindUploadsToActiveId(),
							getPresignedUploadUrl: $.props.getPresignedUploadUrl,
						}),
					),
				step,
			)
		},
		SucceededUploadFile: ($, { attachment }) =>
			$.evolve({
				...withValues({ attachments: [...$.model.values.attachments, attachment] }),
				uploadingFileNames: (names) => names.filter((name) => name !== attachment.fileName),
			}),
		FailedUploadFile: ($, { fileName }) =>
			$.evolve({ uploadingFileNames: (names) => names.filter((name) => name !== fileName) }),
		PressedEscape: ($) => $.run(HandleEscape.make({})),
		CompletedHandleEscape: ($, { blurred }) => (blurred ? $.model : $.emit(LauncherV3FormEvents.RequestedBack())),
		AttachedTicket: ($, { ticket }) => $.evolve(withValues({ ticket })),
		ClearedTicket: ($) => $.evolve(withValues({ ticket: null })),
		ChangedAttachments: ($, { attachments }) => $.evolve(withValues({ attachments: [...attachments] })),
		ChangedAgent: ($, { agent }) => $.evolve(withValues({ agent })),
		ChangedProvider: ($, { provider }) => $.evolve(withValues({ provider })),
		ChangedModel: ($, { model }) => $.evolve(withValues({ model })),
		ChangedEffort: ($, { effort }) =>
			// SAFETY: the agent control emits the efforts its models offer, which are the form's efforts.
			$.evolve(withValues({ effort: effort as Values['effort'] })),
		ChangedFastMode: ($, { enabled }) => $.evolve(withValues({ fastMode: enabled })),
		ChangedPermissionsMode: ($, { mode }) => $.evolve(withValues({ permissionsMode: mode })),
		PickedHost: ($, { hostId }) => $.evolve(withValues({ ...CLEARED_REPOSITORY_SELECTION, hostId })),
		PickedAlternativeHost: ($, { hostId }) => $.evolve(withValues({ hostId })),
		ChangedDirectorySelection: ($) =>
			$.evolve(
				withValues({
					...CLEARED_REPOSITORY_SELECTION,
					projectId: null,
					projectDefaultRepositoryIdentity: null,
				}),
			),
		ChangedDirectory: ($, { directory }) => $.evolve(withValues({ directory })),
		ChangedProjectSelection: ($, { projectId }) =>
			$.model.values.projectId === projectId
				? $.model
				: $.evolve(withValues({ projectId, projectDefaultRepositoryIdentity: null })),
		RequestedCreateProject: ($) => $.evolve({ projectCreateOpen: true }),
		ChangedWorktreeTiming: ($, { timing }) => $.evolve(withValues({ worktreeTiming: timing })),
		ChangedExcludedRepositories: ($, { localPaths }) =>
			$.evolve(withValues({ excludedRepositoryLocalPaths: [...localPaths] })),
		ChangedDefaultRepository: ($, { localPath }) =>
			$.evolve(withValues({ defaultLaunchRepositoryLocalPath: localPath })),
		PickedProjectDefaultRepository: ($, { repositoryIdentity }) =>
			$.evolve(withValues({ projectDefaultRepositoryIdentity: repositoryIdentity })),
		SelectedWorkflow: ($, { workflowType, autoAdvance }) => $.evolve(withValues({ workflowType, autoAdvance })),
		RequestedRevealGraph: ($) => $.evolve(withValues({ graphRevealed: true })),
		ToggledAutoAdvance: ($, { next }) => $.evolve(withValues({ autoAdvance: next })),
		RequestedCloseCreateProjectDialog: ($) => $.evolve({ projectCreateOpen: false }),
		CreatedProject: ($, { project }) =>
			$.evolve(withValues({ projectId: project.id, projectDefaultRepositoryIdentity: null })),
		RequestedResetForm: ($, { values }) => $.evolve({ values }),
		ClickedRetry: ($) => $.run(RetryLaunch.make({ onRetry: $.props.operations.onRetry })),
		ClickedSkip: ($) => $.run(SkipLaunch.make({ onSkip: $.props.operations.onSkip })),
		ClickedReset: ($) => $.run(ResetLaunch.make({ onReset: $.props.operations.onReset })),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'user',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => Msg.ChangedUser({ userId })),
			),
		),
		Subscription.make('host', [model.userId, model.values.hostId], ([userId, hostId]) =>
			launcherSelectedHostStream(userId, hostId).pipe(Stream.map((read) => Msg.ChangedHost({ read }))),
		),
		Subscription.make(
			'host-aliases',
			hostAliasesStream().pipe(Stream.map((result) => Msg.ChangedHostAliases({ aliases: result.data }))),
		),
		Subscription.make(
			'local-host-id',
			localHostIdStream().pipe(Stream.map((localHostId) => Msg.ChangedLocalHostId({ localHostId }))),
		),
		Subscription.make(
			'local-daemon-launch-phase',
			localDaemonLaunchPhaseStream().pipe(Stream.map((phase) => Msg.ChangedLocalDaemonLaunchPhase({ phase }))),
		),
		Subscription.make(
			'host-stats-clock',
			hostStatsClockStream().pipe(Stream.map((nowMs) => Msg.ChangedHostStatsClock({ nowMs }))),
		),
		Subscription.make(
			'projects-v2-enabled',
			launcherV3ProjectsV2EnabledStream().pipe(
				Stream.map((enabled) => Msg.ChangedProjectsV2Enabled({ enabled })),
			),
		),
		Subscription.make(
			'project',
			[model.values.projectId, model.values.hostId, model.projectsV2Enabled],
			([projectId, hostId, enabled]) =>
				launcherV3ProjectQueryStream({ projectId, hostId, enabled }).pipe(
					Stream.map((query) => Msg.ChangedProjectQuery({ data: query.data, error: query.error })),
				),
		),
		Subscription.make(
			'project-sources',
			[model.values.projectId, model.values.hostId, model.projectsV2Enabled],
			([projectId, hostId, enabled]) =>
				launcherV3ProjectSourcesStream({ projectId, hostId, enabled }).pipe(
					Stream.map((query) => Msg.ChangedProjectSources({ sources: query.data?.sources })),
				),
		),
		Subscription.make('workspace-snapshot', [model.values.directory], ([directory]) =>
			launcherV3WorkspaceSnapshotStream(directory).pipe(
				Stream.map((snapshot) => Msg.ChangedWorkspaceSnapshot({ snapshot })),
			),
		),
		Subscription.make(
			'remembered-selection',
			[launcherV3PreferenceKey(model.values.hostId, model.values.directory)],
			([key]) =>
				launcherV3RememberedSelectionStream(key).pipe(
					Stream.map((selection) => Msg.ChangedRememberedSelection({ selection })),
				),
		),
		Subscription.make(
			'send-message-keybinding',
			zustandStream(useSettingsStore, (state) => state.sendMessageKeybinding).pipe(
				Stream.map((keybinding) => Msg.ChangedSendMessageKeybinding({ keybinding })),
			),
		),
		// `<HotkeyScopeBoundary scope={TASK_NEW}>`.
		Subscription.make(
			'hotkey-scope',
			hotkeyScopeStream({ scope: HOTKEY_SCOPES.TASK_NEW, componentName: 'LauncherV3Form' }),
		),
		// Mod+Enter always submits, in both Send-message binding modes.
		Subscription.make(
			'hotkey-mod-enter',
			hotkeyStream('mod+enter', {
				scopes: [HOTKEY_SCOPES.TASK_NEW],
				enableOnFormTags: true,
				enableOnContentEditable: true,
				preventDefault: true,
			}).pipe(Stream.map(() => Msg.RequestedSubmit())),
		),
		model.sendMessageKeybinding === 'enter' &&
			Subscription.make('hotkey-form-field-submit', [HOTKEY_SCOPES.TASK_NEW], ([scope]) =>
				formFieldSubmitHotkeyStream(scope).pipe(Stream.map(() => Msg.RequestedSubmit())),
			),
		Subscription.make(
			'hotkey-escape',
			hotkeyStream('escape', {
				scopes: [HOTKEY_SCOPES.TASK_NEW],
				enableOnFormTags: true,
				enableOnContentEditable: true,
				preventDefault: true,
			}).pipe(Stream.map(() => Msg.PressedEscape())),
		),
	],
	view: (h, model) => {
		const { values, uploadingFileNames } = model
		const { disabled = false, operations, draftController } = h.props
		const formDisabled = disabled || model.submitInFlight
		const project = projectOf(model)
		const workspace = workspaceOf(model)
		const shownBlocker = refreshHostLaunchBlocker(model.blockedReason, values.hostId, selectedHostOf(model))
		const sendMessageShortcutLabel = formatShortcut(resolveKeybindingDisplay(model.sendMessageKeybinding))
		const hasWorktree = project.projectId === null

		const permission = (key: string) =>
			LauncherPermissionControlWired(h, {
				key,
				props: {
					permissionsMode: values.permissionsMode,
					agent: values.agent,
					disabled: formDisabled,
					idPrefix: key,
				},
				onEmit: { Picked: ({ mode }) => Msg.ChangedPermissionsMode({ mode }), Blurred: () => undefined },
			})
		const attachments = (key: string) =>
			LauncherAttachmentControlWired(h, {
				key,
				props: { ticket: values.ticket, disabled: formDisabled },
				onEmit: {
					AttachedTicket: ({ ticket }) => Msg.AttachedTicket({ ticket }),
					RequestedAddFiles: ({ files }) => Msg.RequestedAddFiles({ files }),
				},
			})
		const host = (key: string) =>
			LauncherHostControlWired(h, {
				key,
				props: {
					hostId: values.hostId,
					agent: values.agent,
					provider: values.provider,
					disabled: formDisabled,
				},
				onEmit: { ChangedHost: ({ hostId }) => Msg.PickedHost({ hostId }), Blurred: () => undefined },
			})
		const directory = (key: string) =>
			LauncherDirectoryControlWired(h, {
				key,
				props: {
					directory: values.directory,
					hostId: values.hostId,
					projectId: values.projectId,
					disabled: formDisabled,
					createProjectEnabled: model.projectsV2Enabled,
				},
				onEmit: {
					ChangedDirectorySelection: () => Msg.ChangedDirectorySelection(),
					ChangedDirectory: ({ directory: next }) => Msg.ChangedDirectory({ directory: next }),
					ChangedProjectSelection: ({ projectId }) => Msg.ChangedProjectSelection({ projectId }),
					Blurred: () => undefined,
					RequestedCreateProject: () => Msg.RequestedCreateProject(),
				},
			})
		const worktree = (key: string) =>
			LauncherWorktreeTimingControlWired(h, {
				timing: values.worktreeTiming,
				workspace,
				disabled: formDisabled,
				onChangeTiming: (timing) => Msg.ChangedWorktreeTiming({ timing }),
				key,
			})
		const workflow = (key: string) =>
			LauncherWorkflowControl(h, {
				key,
				props: {
					workflowType: values.workflowType,
					autoAdvance: values.autoAdvance,
					presentation: values.workflowPresentation,
					disabled: formDisabled,
				},
				onEmit: {
					SelectedWorkflow: ({ workflowType, autoAdvance }) =>
						Msg.SelectedWorkflow({ workflowType, autoAdvance }),
					RequestedRevealGraph: () => Msg.RequestedRevealGraph(),
				},
			})
		const autoAdvance = (key: string) =>
			LauncherAutoAdvanceControl(h, {
				key,
				props: { autoAdvance: values.autoAdvance, workflowType: values.workflowType, disabled: formDisabled },
				onEmit: { Toggled: ({ next }) => Msg.ToggledAutoAdvance({ next }), Blurred: () => undefined },
			})

		return h.form
			.attrs({ 'aria-label': 'Launcher V3', novalidate: '' })
			.class('h-full')
			.on('submit', Msg.RequestedSubmit(), { preventDefault: true })
			.onMount(
				ViewportFileDrop({ enabled: !disabled }).pipe(Mount.map((files) => Msg.RequestedAddFiles({ files }))),
			)
			.children(
				LauncherV3View(h, {
					identity: LauncherIdentityWired(h, {
						props: {
							title: values.title,
							slug: values.slug,
							prompt: values.prompt,
							ticket: values.ticket,
							disabled: formDisabled,
						},
						onEmit: {
							UpdatedTitle: ({ value }) => Msg.UpdatedTitle({ value }),
							BlurredTitle: () => undefined,
							UpdatedSlug: ({ value }) => Msg.UpdatedSlug({ value }),
							BlurredSlug: () => undefined,
							GeneratedIdentity: () => Msg.GeneratedIdentity(),
						},
					}),
					prompt: LauncherPromptWired(h, {
						props: {
							prompt: values.prompt,
							hostId: values.hostId,
							agent: values.agent,
							directory: values.directory,
							disabled: formDisabled,
							acceptsFilePaste: true,
							submittable: true,
						},
						onEmit: {
							ChangedPrompt: ({ value }) => Msg.ChangedPrompt({ value }),
							BlurredPrompt: () => undefined,
							PastedFiles: ({ files }) => Msg.RequestedAddFiles({ files }),
							RequestedSubmit: () => Msg.RequestedSubmit(),
						},
					}),
					uploads: LauncherAttachmentChipsWired(h, {
						ticket: values.ticket,
						attachments: values.attachments,
						uploadingFileNames,
						disabled: formDisabled,
						onClearTicket: Msg.ClearedTicket(),
						onChangeAttachments: (next) => Msg.ChangedAttachments({ attachments: next }),
					}),
					agent: LauncherAgentControlWired(h, {
						props: {
							agent: values.agent,
							provider: values.provider,
							model: values.model,
							effort: values.effort,
							fastMode: values.fastMode,
							permissionsMode: values.permissionsMode,
							hostId: values.hostId,
							disabled: formDisabled,
						},
						onEmit: {
							ChangedAgent: ({ agent }) => Msg.ChangedAgent({ agent }),
							ChangedProvider: ({ provider }) => Msg.ChangedProvider({ provider }),
							ChangedModel: ({ model: next }) => Msg.ChangedModel({ model: next }),
							ChangedEffort: ({ effort }) => Msg.ChangedEffort({ effort }),
							ChangedFastMode: ({ enabled }) => Msg.ChangedFastMode({ enabled }),
							ChangedPermissionsMode: ({ mode }) => Msg.ChangedPermissionsMode({ mode }),
							Blurred: () => undefined,
						},
					}),
					tray: LauncherTrayView(h, {
						key: 'tray',
						props: { keys: hasWorktree ? TRAY_KEYS_WITH_WORKTREE : TRAY_KEYS_WITHOUT_WORKTREE },
						slots: {
							attachments: attachments('attachments'),
							'overflow-attachments': attachments('overflow-attachments'),
							permission: permission('permission'),
							'overflow-permission': permission('overflow-permission'),
							host: host('host'),
							'overflow-host': host('overflow-host'),
							directory: directory('directory'),
							'overflow-directory': directory('overflow-directory'),
							worktree: worktree('worktree'),
							'overflow-worktree': worktree('overflow-worktree'),
							workflow: workflow('workflow'),
							'overflow-workflow': workflow('overflow-workflow'),
							'auto-advance': autoAdvance('auto-advance'),
							'overflow-auto-advance': autoAdvance('overflow-auto-advance'),
							submit: LauncherV3Submit(h, {
								disabled: disabled || uploadingFileNames.length > 0,
								submitting: model.submitInFlight,
								waiting: model.waitingForIdentity,
								submitShortcutLabel: sendMessageShortcutLabel,
							}),
						},
					}),
					'host-state': LauncherHostStateNoticeWired(h, { props: { hostId: values.hostId } }),
					'host-pressure': LauncherHostPressureNoticeWired(h, {
						props: { hostId: values.hostId },
						onEmit: { PickedAlternativeHost: ({ hostId }) => Msg.PickedAlternativeHost({ hostId }) },
					}),
					chips: LauncherSuggestionChipsWired(h, { props: { disabled: formDisabled } }),
					workspace: hasWorktree
						? LauncherWorkspaceDrawerWired(h, {
								props: {
									workspace,
									defaultRepository: values.defaultLaunchRepositoryLocalPath,
									disabled: formDisabled,
								},
								onEmit: {
									ChangedExcludedRepositories: ({ localPaths }) =>
										Msg.ChangedExcludedRepositories({ localPaths }),
									ChangedDefaultRepository: ({ localPath }) =>
										Msg.ChangedDefaultRepository({ localPath }),
								},
							})
						: LauncherProjectDrawerWired(h, {
								props: {
									project,
									defaultRepository: values.projectDefaultRepositoryIdentity,
									disabled: formDisabled,
								},
								onEmit: {
									PickedDefaultRepository: ({ repositoryIdentity }) =>
										Msg.PickedProjectDefaultRepository({ repositoryIdentity }),
								},
							}),
					'workflow-graph': LauncherWorkflowGraphWired(h, {
						props: {
							workflowType: values.workflowType,
							autoAdvance: values.autoAdvance,
							worktreeTiming: values.worktreeTiming,
							graphRevealed: values.graphRevealed,
						},
					}),
					status: LauncherV3Status(h, {
						message: operations.steps.length || operations.recovery ? null : (shownBlocker?.label ?? null),
						waiting: model.waitingForIdentity,
					}),
					progress: LauncherProgressWired(h, {
						operations,
						onRetry: Msg.ClickedRetry(),
						onSkip: Msg.ClickedSkip(),
						onReset: Msg.ClickedReset(),
					}),
					drafts: LauncherRecentDraftsWired(h, {
						props: { values, baseline: model.baseline, disabled, draftController },
						onEmit: { RequestedResetForm: ({ values: next }) => Msg.RequestedResetForm({ values: next }) },
					}),
				}),
				CreateProjectDialog(h, {
					props: { open: model.projectCreateOpen },
					onEmit: {
						RequestedClose: () => Msg.RequestedCloseCreateProjectDialog(),
						Created: ({ project: created }) => Msg.CreatedProject({ project: created }),
					},
				}),
				h.slots.overlays,
			)
	},
})
