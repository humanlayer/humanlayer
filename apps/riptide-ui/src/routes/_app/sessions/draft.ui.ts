import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { WorkspaceSetupState } from '@humanlayer/schemas/effect/workspace'
import type { PermissionsMode } from '@humanlayer/ui/constants/permission-modes'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { and, eq } from '@tanstack/db'
import { Schema, Stream } from 'effect'

import type { ExistingDraft } from '@/components/DraftLauncher'
import { DraftLauncher } from '@/components/DraftLauncher.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { homeDirectoryStream } from '@/hooks/use-home-directory.ui'
import { resolveDraftWorkingDirectory } from '@/lib/draft-working-directory'

// The draft route's search params (`DraftSearchSchema` of draft.tsx), as props.
export const DraftRouteProps = Schema.Struct({
	draftId: Schema.optional(Schema.String),
	taskId: Schema.optional(Schema.String),
	prompt: Schema.optional(Schema.String),
	slashCommand: Schema.optional(Schema.String),
	title: Schema.optional(Schema.String),
	workingDirectory: Schema.optional(Schema.String),
	permissionsMode: Schema.optional(opaque<PermissionsMode>()),
	model: Schema.optional(Schema.String),
	updateTaskDir: Schema.optional(Schema.Boolean),
	diffCommentDeliveryMode: Schema.optional(Schema.Literals(['send', 'send-and-resolve'])),
	diffCommentRootIds: Schema.optional(Schema.Array(Schema.String)),
})

// Load draft if draftId is provided.
const draftStream = (draftId: string | null) =>
	syncLiveQueryStream((q, sync) =>
		draftId
			? q.from({ sessions: sync.sessionsCollection }).where(({ sessions }) => eq(sessions.id, draftId))
			: undefined,
	).pipe(
		// SAFETY: the sessions row of a draft has the ExistingDraft columns (the route cast it the same way).
		Stream.map((read) => read.data?.[0] as ExistingDraft | undefined),
	)

// Load task if taskId is provided (to get default_working_directory).
const taskStream = (taskId: string | null) =>
	syncLiveQueryStream((q, sync) =>
		taskId ? q.from({ tasks: sync.tasksCollection }).where(({ tasks }) => eq(tasks.id, taskId)) : undefined,
	).pipe(Stream.map((read) => read.data?.[0]))

// Load the user's task settings if taskId is provided.
const taskUserSettingsStream = (taskId: string | null, userId: string | null) =>
	syncLiveQueryStream((q, sync) =>
		taskId && userId
			? q
					.from({ settings: sync.taskUserSettingsCollection })
					.where(({ settings }) => and(eq(settings.task_id, taskId), eq(settings.user_id, userId)))
			: undefined,
	).pipe(Stream.map((read) => read.data?.[0]))

const workspaceSetupStateStream = (taskId: string | null, hostId: string | null) =>
	syncLiveQueryStream((q, sync) =>
		taskId && hostId
			? q
					.from({ setup: sync.taskWorkspaceSetupForHostCollection })
					.where(({ setup }) => and(eq(setup.task_id, taskId), eq(setup.host_id, hostId)))
			: undefined,
	).pipe(Stream.map((read): WorkspaceSetupState | null => read.data?.[0]?.workspace_setup_state ?? null))

type DraftRow = Stream.Success<ReturnType<typeof draftStream>>
type TaskRow = Stream.Success<ReturnType<typeof taskStream>>
type TaskUserSettingsRow = Stream.Success<ReturnType<typeof taskUserSettingsStream>>

const DraftRouteMessage = UiSchema.TaggedEnum({
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedDefaultDirectory: { defaultDirectory: Schema.String },
	ChangedHomeDirectory: { homeDirectory: Schema.String },
	ChangedDraft: { draft: opaque<DraftRow>() },
	ChangedTask: { task: opaque<TaskRow>() },
	ChangedTaskUserSettings: { settings: opaque<TaskUserSettingsRow>() },
	ChangedWorkspaceSetupState: { state: opaque<WorkspaceSetupState | null>() },
})
const Msg = DraftRouteMessage

// The draft form's key: it remounts when the draft or the search params change, as the React route's `key` did.
const keyOf = (
	props: typeof DraftRouteProps.Type,
	existingDraftId: string | undefined,
	resolvedWorkingDirectory: string | undefined,
): string => {
	const keyParts = [
		existingDraftId ?? '',
		props.taskId ?? '',
		props.prompt ? props.prompt.slice(0, 50) : '', // Use first 50 chars of prompt for key
		props.slashCommand ?? '',
		props.title ?? '',
		resolvedWorkingDirectory ?? '',
		props.permissionsMode ?? '',
		props.model ?? '',
		props.updateTaskDir ? 'updateTaskDir' : '',
		props.diffCommentDeliveryMode ?? '',
		props.diffCommentRootIds?.join(',') ?? '',
	].filter(Boolean)
	return keyParts.length > 0 ? keyParts.join('-') : 'new'
}

// `/sessions/draft`: fetches the draft data and renders the form with a key.
// `DraftRoute` takes the route's search params as props: `<Island component={DraftRoute} props={search} />`.
export const DraftRoute = Html.component({
	name: 'DraftRoute',
	props: DraftRouteProps,
	model: Schema.Struct({
		userId: Schema.NullOr(Schema.String),
		defaultDirectory: Schema.String,
		homeDirectory: Schema.NullOr(Schema.String),
		draft: opaque<DraftRow>(),
		task: opaque<TaskRow>(),
		userTaskSettings: opaque<TaskUserSettingsRow>(),
		workspaceSetupState: opaque<WorkspaceSetupState | null>(),
	}),
	message: DraftRouteMessage,
}).make({
	init: () => ({
		userId: (hasBridge(AuthBridge) ? readBridge(AuthBridge).user?.id : undefined) ?? null,
		defaultDirectory: useSettingsStore.getState().defaultDirectory,
		homeDirectory: null,
		draft: undefined,
		task: undefined,
		userTaskSettings: undefined,
		workspaceSetupState: null,
	}),
	update: {
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedDefaultDirectory: ($, { defaultDirectory }) => $.evolve({ defaultDirectory }),
		ChangedHomeDirectory: ($, { homeDirectory }) => $.evolve({ homeDirectory }),
		ChangedDraft: ($, { draft }) => $.evolve({ draft }),
		ChangedTask: ($, { task }) => $.evolve({ task }),
		ChangedTaskUserSettings: ($, { settings }) => $.evolve({ userTaskSettings: settings }),
		ChangedWorkspaceSetupState: ($, { state }) => $.evolve({ workspaceSetupState: state }),
	},
	subscriptions: ({ model, props }) => {
		const draftId = props.draftId ?? null
		const taskId = props.taskId ?? null
		return [
			Subscription.make(
				'user-id',
				bridgeStream(AuthBridge).pipe(
					Stream.map((auth) => auth.user?.id ?? null),
					Stream.changes,
					Stream.map((userId) => Msg.ChangedUserId({ userId })),
				),
			),
			Subscription.make(
				'default-directory',
				zustandStream(useSettingsStore, (state) => state.defaultDirectory).pipe(
					Stream.map((defaultDirectory) => Msg.ChangedDefaultDirectory({ defaultDirectory })),
				),
			),
			Subscription.make(
				'home-directory',
				homeDirectoryStream().pipe(Stream.map((homeDirectory) => Msg.ChangedHomeDirectory({ homeDirectory }))),
			),
			Subscription.make('draft', [draftId], ([id]) =>
				draftStream(id).pipe(Stream.map((draft) => Msg.ChangedDraft({ draft }))),
			),
			Subscription.make('task', [taskId], ([id]) =>
				taskStream(id).pipe(Stream.map((task) => Msg.ChangedTask({ task }))),
			),
			Subscription.make('task-user-settings', [taskId, model.userId], ([id, userId]) =>
				taskUserSettingsStream(id, userId).pipe(
					Stream.map((settings) => Msg.ChangedTaskUserSettings({ settings })),
				),
			),
			Subscription.make(
				'workspace-setup-state',
				[taskId, model.userTaskSettings?.host_id ?? null],
				([id, hostId]) =>
					workspaceSetupStateStream(id, hostId).pipe(
						Stream.map((state) => Msg.ChangedWorkspaceSetupState({ state })),
					),
			),
		]
	},
	view: (h, model) => {
		const props = h.props
		const existingDraft = model.draft
		const task = model.task
		// Resolve working directory with priority:
		// 1. Existing draft's working directory (editing a draft)
		// 2. Explicit query param (e.g., from "proceed to implement" button)
		// 3. User's task settings for this task
		// 4. Task's default working directory (only for task owners)
		// 5. Multi-repo workspace primary repo under the user's local base
		// 6. User's default directory from settings
		const resolvedWorkingDirectory = resolveDraftWorkingDirectory({
			existingDraft,
			workingDirectoryParam: props.workingDirectory,
			userTaskSettings: model.userTaskSettings,
			task: task
				? {
						...task,
						workspace_spec: task.workspace_spec ?? null,
						workspace_state: task.workspace_state ?? null,
					}
				: null,
			userId: model.userId ?? undefined,
			defaultDirectory: model.defaultDirectory,
			homeDirectory: model.homeDirectory,
			workspaceSetupState: model.workspaceSetupState,
		})
		return DraftLauncher(h, {
			key: keyOf(props, existingDraft?.id, resolvedWorkingDirectory),
			props: {
				existingDraft: existingDraft ?? null,
				draftId: props.draftId,
				taskId: props.taskId,
				initialPrompt: props.prompt,
				initialSlashCommand: props.slashCommand,
				initialTitle: props.title,
				initialWorkingDirectory: resolvedWorkingDirectory,
				initialPermissionsMode: props.permissionsMode,
				initialModel: props.model,
				initialUpdateTaskDir: props.updateTaskDir,
				diffCommentDeliveryMode: props.diffCommentDeliveryMode,
				diffCommentRootIds: props.diffCommentRootIds,
			},
		})
	},
})
