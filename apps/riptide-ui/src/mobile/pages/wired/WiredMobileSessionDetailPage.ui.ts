import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import type { PermissionUpdate } from '@humanlayer/db/zodschemas/permission-update'
import type { ArtifactViewMode } from '@humanlayer/ui/components/artifact-viewer.ui'
import type { PermissionsModeNoBypass } from '@humanlayer/ui/constants/permission-modes'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { isDefinedError } from '@orpc/client'
import { and, eq } from '@tanstack/db'
import { Data, Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'
import { uuidv7 } from 'uuidv7'

import { SyncBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { readApi } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { hostModelRegistryStream } from '@/hooks/live-queries/use-model-registry.ui'
import type { SessionHostSnapshot } from '@/hooks/live-queries/use-session-host-state.ui'
import { sessionHostStateStream } from '@/hooks/live-queries/use-session-host-state.ui'
import { artifactContentStream } from '@/hooks/live-queries/useArtifactContent.ui'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts.ui'
import { taskArtifactsStream } from '@/hooks/live-queries/useTaskArtifacts.ui'
import {
	type SessionHostAuth,
	sessionHostAuthStream,
	sessionHostStatus,
} from '@/hooks/session-detail/useSessionHostStatus.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { codingAgentSetupHostStream } from '@/hooks/use-coding-agent-setup-host.ui'
import {
	confirmFastModeToggle,
	decideFastModeToggle,
	fastModeWarningAcknowledgedStream,
} from '@/hooks/useFastModeToggleGuard.ui'
import { planFileUploads, UploadOutcome, uploadDecision, uploadFile } from '@/hooks/useFileUpload.ui'
import { keybindingDisplaysStream, readKeybindingDisplays } from '@/hooks/useKeybindingDisplays.ui'
import { multiplayerPromptingNowStream } from '@/hooks/useMultiplayerPromptingNow.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { sessionActions } from '@/hooks/useSessionActions.ui'
import type { ApprovalRow, EventRow } from '@/hooks/useSessionEvents.ui'
import { sessionEvents } from '@/hooks/useSessionEvents.ui'
import { sessionPermissionsOf } from '@/hooks/useSessionPermissions.ui'
import { type SessionQueuedMessages, sessionQueuedMessagesStream } from '@/hooks/useSessionQueuedMessages.ui'
import { taskPermissionsOf, type TaskPermissions, taskPermissionsStream } from '@/hooks/useTaskPermissions.ui'
import {
	type TaskUserSettingsRow,
	taskSettingsActionsOf,
	taskSettingsOf,
	taskUserSettingsStream,
} from '@/hooks/useTaskSettings.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'
import { type KeybindingDisplays, shortcutKeycaps } from '@/hotkeysCatalog'
import { captureException } from '@/integrations/sentry/sentry'
import type { CodingAgentSetupHost } from '@/lib/coding-agent-setup'
import { isContextWarningShown } from '@/lib/context-warning'
import { BUNDLED_MODEL_REGISTRY, type ModelRegistry } from '@/lib/model-registry'
import { getSenderPresentation } from '@/lib/sender-presentation'
import type { MobileArtifactItem } from '@/mobile/components/pure/MobileArtifactSheet.ui'
import type { MobileInputAttachment } from '@/mobile/components/pure/MobileInput.ui'
import {
	type ArtifactsControllerState,
	closedArtifact,
	closedArtifactsController,
	initialArtifactsControllerState,
	openedArtifactsController,
	pickedArtifact,
	pickedViewMode,
	WiredMobileArtifactsController,
} from '@/mobile/components/wired/WiredMobileArtifactsController.ui'
import { WiredMobileSessionComposer } from '@/mobile/components/wired/WiredMobileSessionComposer.ui'
import {
	approveMobileApproval,
	approveMobileApprovalWithSuggestions,
	cancelMobileDeny,
	clearedApprovingApprovalId,
	type DenyingApproval,
	denyingApprovalStream,
	startMobileDeny,
	submitMobileDeny,
} from '@/mobile/hooks/useMobileApprovalFlow.ui'
import {
	changeMobileEffort,
	changeMobileModel,
	changeMobilePermissionsMode,
	commitMobileFastMode,
	dispatchMobileMessage,
	hideMobileContextWarning,
	interruptMobileSession,
	type MobileControlsSettings,
	type MobileDraftContent,
	MobileErrorAction,
	MobileSendDecision,
	mobileControlsSettingsStream,
	mobileCommentsMessageOf,
	mobileDirectSendDecisionOf,
	mobileDraftStream,
	mobileInputValueOf,
	mobileSendDecisionOf,
	mobileSessionControlsOf,
	notifyMobileSendBlocked,
	openMobileCodingAgentSetup,
	openMobileDiagnostics,
	setMobileDraft,
	toggleMobileAutoAdvance,
	toggleMobileBypass,
	withMobileAttachment,
	withoutMobileAttachment,
} from '@/mobile/hooks/useMobileSessionControls.ui'
import {
	formatMobileTaskComments,
	mobileCommentSeenStream,
	mobileTaskArtifactNamesStream,
	mobileTaskCommentRowsStream,
	mobileTaskCommentsOf,
	resolveAllMobileTaskComments,
} from '@/mobile/hooks/useMobileTaskComments.ui'
import { MobileSessionDetailPage } from '@/mobile/pages/pure/MobileSessionDetailPage.ui'
import { classifyDbArtifacts, extractOperationsByFilename } from '@/utils/sidebar-transforms'
import { showUndoToast } from '@/utils/undoToast'

const sessionRowsStream = (sessionId: string) =>
	syncLiveQueryStream((q, { sessionsCollection }) =>
		q.from({ sessions: sessionsCollection }).where(({ sessions }) => eq(sessions.id, sessionId)),
	)

const taskRowsStream = (taskId: string | null) =>
	syncLiveQueryStream((q, { tasksCollection }) =>
		taskId ? q.from({ tasks: tasksCollection }).where(({ tasks }) => eq(tasks.id, taskId)) : undefined,
	)

// Indexable eq-only predicate; system events are filtered in `sessionEvents` (a not() conjunct here would force a
// full-collection re-filter on every sync commit batch).
const eventRowsStream = (sessionId: string) =>
	syncLiveQueryStream((q, { eventsCollection }) =>
		q.from({ events: eventsCollection }).where(({ events }) => eq(events.session_id, sessionId)),
	)

const approvalRowsStream = (sessionId: string) =>
	syncLiveQueryStream((q, { approvalsCollection }) =>
		q.from({ approvals: approvalsCollection }).where(({ approvals }) => eq(approvals.session_id, sessionId)),
	)

// Non-deleted artifacts of the session's task, newest first.
const artifactRowsStream = (taskId: string | null) =>
	syncLiveQueryStream((q, { artifactsMetadataCollection }) =>
		taskId
			? q
					.from({ artifacts: artifactsMetadataCollection })
					.where(({ artifacts }) => and(eq(artifacts.task_id, taskId), eq(artifacts.is_deleted, false)))
					.select(({ artifacts }) => ({
						id: artifacts.id,
						file_name: artifacts.file_name,
						task_slug: artifacts.task_slug,
						resource_owner_user_id: artifacts.resource_owner_user_id,
						share_key: artifacts.share_key,
						share_enabled: artifacts.share_enabled,
						storage_type: artifacts.storage_type,
					}))
					.orderBy(({ artifacts }) => artifacts.last_updated_at, 'desc')
			: undefined,
	)

type SessionRow = NonNullable<Stream.Success<ReturnType<typeof sessionRowsStream>>['data']>[number]
type TaskRow = NonNullable<Stream.Success<ReturnType<typeof taskRowsStream>>['data']>[number]
type ArtifactRow = NonNullable<Stream.Success<ReturnType<typeof artifactRowsStream>>['data']>[number]
type SendToSession = (text: string) => 'queued' | 'sent' | false

const NO_USER: UserInfoState = {
	dbOrganizationId: undefined,
	userId: undefined,
	commitTrackingEnabled: false,
	prTrackingEnabled: false,
	isLoading: true,
}

const NO_HOST: SessionHostSnapshot = { state: null, isLocal: false, hostLabel: null, shortHostId: null }

const NO_QUEUED: SessionQueuedMessages = { messages: [], count: 0 }

const PageModel = Schema.Struct({
	session: opaque<SessionRow | undefined>(),
	currentTask: opaque<TaskRow | undefined>(),
	auth: opaque<SessionHostAuth>(),
	user: opaque<UserInfoState>(),
	members: opaque<OrgMembersState>(),
	host: opaque<SessionHostSnapshot>(),
	userSettings: opaque<TaskUserSettingsRow | undefined>(),
	taskPermissions: opaque<TaskPermissions>(),
	multiplayerPromptingEnabled: Schema.Boolean,
	now: Schema.Number,
	eventRows: opaque<ReadonlyArray<EventRow> | undefined>(),
	approvalRows: opaque<ReadonlyArray<ApprovalRow> | undefined>(),
	queued: opaque<SessionQueuedMessages>(),
	dbArtifacts: opaque<ReadonlyArray<ArtifactRow> | undefined>(),
	taskArtifacts: opaque<ReadonlyArray<TaskArtifact>>(),
	approvingApprovalId: Schema.NullOr(Schema.String),
	denyingApproval: opaque<DenyingApproval>(),
	inputValue: Schema.String,
	settings: opaque<MobileControlsSettings>(),
	models: opaque<ModelRegistry>(),
	setupHost: opaque<CodingAgentSetupHost | null>(),
	comments: opaque<ReadonlyArray<ArtifactComment>>(),
	filenameByArtifactId: opaque<ReadonlyMap<string, string>>(),
	lastSeenByThread: opaque<Record<string, number>>(),
	fastModeAcknowledged: Schema.Boolean,
	keybindingDisplays: opaque<KeybindingDisplays>(),
	attachments: opaque<ReadonlyArray<MobileInputAttachment>>(),
	pendingUploadCount: Schema.Number,
	reservedFileNames: opaque<ReadonlyArray<string>>(),
	isModelSelectorOpen: Schema.Boolean,
	isEffortSelectorOpen: Schema.Boolean,
	isSubmittingContinue: Schema.Boolean,
	fastModePendingEnable: Schema.Boolean,
	artifactsController: opaque<ArtifactsControllerState>(),
	artifactContent: opaque<string | undefined>(),
})
type Model = typeof PageModel.Type

const Message = UiSchema.TaggedEnum({
	ChangedSession: { session: opaque<SessionRow | undefined>() },
	ChangedTask: { task: opaque<TaskRow | undefined>() },
	ChangedAuth: { auth: opaque<SessionHostAuth>() },
	ChangedUser: { user: opaque<UserInfoState>() },
	ChangedMembers: { members: opaque<OrgMembersState>() },
	ChangedHost: { host: opaque<SessionHostSnapshot>() },
	ChangedUserSettings: { userSettings: opaque<TaskUserSettingsRow | undefined>() },
	ChangedTaskPermissions: { taskPermissions: opaque<TaskPermissions>() },
	ChangedMultiplayerPrompting: { enabled: Schema.Boolean },
	TickedPromptingClock: { now: Schema.Number },
	ChangedEvents: { rows: opaque<ReadonlyArray<EventRow> | undefined>() },
	ChangedApprovals: { rows: opaque<ReadonlyArray<ApprovalRow> | undefined>() },
	ChangedQueued: { queued: opaque<SessionQueuedMessages>() },
	ChangedArtifacts: { artifacts: opaque<ReadonlyArray<ArtifactRow> | undefined>() },
	ChangedTaskArtifacts: { artifacts: opaque<ReadonlyArray<TaskArtifact>>() },
	ChangedDenyingApproval: { denyingApproval: opaque<DenyingApproval>() },
	ChangedDraft: { inputValue: Schema.String },
	ChangedSettings: { settings: opaque<MobileControlsSettings>() },
	ChangedModels: { models: opaque<ModelRegistry>() },
	ChangedSetupHost: { setupHost: opaque<CodingAgentSetupHost | null>() },
	ChangedComments: { comments: opaque<ReadonlyArray<ArtifactComment>>() },
	ChangedFilenames: { filenameByArtifactId: opaque<ReadonlyMap<string, string>>() },
	ChangedCommentSeen: { lastSeenByThread: opaque<Record<string, number>>() },
	ChangedFastModeAcknowledged: { acknowledged: Schema.Boolean },
	ChangedKeybindingDisplays: { keybindingDisplays: opaque<KeybindingDisplays>() },
	ChangedArtifactContent: { content: opaque<string | undefined>() },
	ClickedBack: {},
	RequestedApprove: { approvalId: Schema.String },
	RequestedDeny: { approvalId: Schema.String },
	RequestedApproveWithSuggestions: { approvalId: Schema.String, applied: opaque<PermissionUpdate[]>() },
	RequestedQueuedSendNow: { id: Schema.String },
	RequestedQueuedRemove: { id: Schema.String },
	CompletedApproval: { approvalId: Schema.String },
	CompletedDispatch: { intent: Schema.Literals(['queue', 'send']) },
	CompletedUploadFile: { outcome: opaque<UploadOutcome>() },
	CompletedSendComments: { sent: Schema.Boolean },
	ClickedSignInToClaude: {},
	ClickedSetUpCodex: {},
	ClickedShowDiagnostics: {},
	ClickedDismissContextWarning: {},
	ToggledBypass: {},
	PickedPermissionMode: { mode: opaque<PermissionsModeNoBypass>() },
	ToggledAutoAdvance: {},
	ToggledArchive: {},
	PickedFiles: { files: opaque<ReadonlyArray<File>>() },
	UpdatedInput: { value: Schema.String },
	RequestedSend: {},
	RemovedAttachment: { id: Schema.String },
	RequestedInterrupt: {},
	CancelledDeny: {},
	ClickedModel: {},
	ClickedEffort: {},
	ToggledFastMode: { next: Schema.Boolean },
	RequestedSendComments: {},
	PickedModel: { value: Schema.String },
	RequestedModelSelectorOpenChange: { open: Schema.Boolean },
	PickedEffort: { value: Schema.String },
	RequestedEffortSelectorOpenChange: { open: Schema.Boolean },
	RequestedFastModeWarningOpenChange: { open: Schema.Boolean },
	ConfirmedFastMode: { dontAskAgain: Schema.Boolean },
	ClickedOpenArtifacts: {},
	RequestedOpenArtifactSheet: {},
	RequestedCloseArtifactSheet: {},
	PickedArtifact: { artifactId: Schema.String },
	RequestedCloseArtifact: {},
	PickedViewMode: { mode: opaque<ArtifactViewMode>() },
})

// ===== Commands =====

const UserArg = opaque<UserInfoState>()
const SessionArg = opaque<SessionRow | undefined>()

const NavigateBack = Command.make(
	'app/mobile/NavigateBackFromSession',
	{ args: { taskId: Schema.NullOr(Schema.String) } },
	({ taskId }) =>
		(taskId
			? navigate({ to: '/tasks/$taskId', params: { taskId } })
			: navigate({ to: '/sessions', search: { tab: 'sessions' } })
		).pipe(Effect.as(Component.noop)),
)

const ApproveApproval = Command.make(
	'app/mobile/ApproveApproval',
	{ args: { approvalId: Schema.String } },
	({ approvalId }) => approveMobileApproval(approvalId).pipe(Effect.as(Message.CompletedApproval({ approvalId }))),
)

const ApproveApprovalWithSuggestions = Command.make(
	'app/mobile/ApproveApprovalWithSuggestions',
	{ args: { approvalId: Schema.String, applied: opaque<PermissionUpdate[]>() } },
	({ approvalId, applied }) =>
		approveMobileApprovalWithSuggestions(approvalId, applied).pipe(
			Effect.as(Message.CompletedApproval({ approvalId })),
		),
)

const StartDeny = Command.make(
	'app/mobile/StartDeny',
	{ args: { approvalId: Schema.String, events: opaque<Parameters<typeof startMobileDeny>[1]>() } },
	({ approvalId, events }) => startMobileDeny(approvalId, events).pipe(Effect.as(Component.noop)),
)

const CancelDeny = Command.make('app/mobile/CancelDeny', { args: {} }, () =>
	cancelMobileDeny().pipe(Effect.as(Component.noop)),
)

const SubmitDeny = Command.make('app/mobile/SubmitDeny', { args: { message: Schema.String } }, ({ message }) =>
	submitMobileDeny(message).pipe(Effect.as(Component.noop)),
)

class QueuedSendFailed extends Data.TaggedError('QueuedSendFailed')<{ readonly cause: unknown }> {}

// Same error mapping as desktop's useSessionSendControls: a message that was already delivered comes back as
// QUEUED_MESSAGE_SEND_FAILED.
const SendQueuedNow = Command.make(
	'app/mobile/SendQueuedNow',
	{ args: { user: UserArg, sessionId: Schema.String, queuedMessageId: Schema.String } },
	({ user, sessionId, queuedMessageId }) =>
		Effect.suspend(() => {
			const transaction = sessionActions(user).sendQueuedMessageNow({ sessionId, queuedMessageId })
			return Effect.tryPromise({
				try: () => transaction.isPersisted.promise,
				catch: (cause) => new QueuedSendFailed({ cause }),
			})
		}).pipe(
			Effect.catch(({ cause: err }) =>
				Effect.sync(() => {
					// SAFETY: a defined oRPC error carries a string code.
					if (isDefinedError(err) && (err as { code?: string }).code === 'QUEUED_MESSAGE_SEND_FAILED') {
						toast.error('That message was already delivered')
					} else {
						toast.error('Could not send queued message')
					}
					captureException(err instanceof Error ? err : new Error(String(err)), {
						tags: { error_type: 'send_queued_now_failed' },
						extra: { sessionId },
					})
				}),
			),
			Effect.as(Component.noop),
		),
)

const RemoveQueuedMessage = Command.make(
	'app/mobile/RemoveQueuedMessage',
	{ args: { user: UserArg, sessionId: Schema.String, queuedMessageId: Schema.String } },
	({ user, sessionId, queuedMessageId }) =>
		Effect.sync(() => {
			sessionActions(user).deleteQueuedMessage({ sessionId, queuedMessageId })
			return Component.noop
		}),
)

// Archive/unarchive from the composer's action-button row, with undo toast (mirrors desktop's useSessionArchiveAndTask
// minus terminal cleanup: no PTYs on mobile).
const ToggleArchive = Command.make(
	'app/mobile/ToggleSessionArchive',
	{ args: { user: UserArg, session: opaque<SessionRow>(), sessionTitle: Schema.String } },
	({ user, session, sessionTitle }) =>
		Effect.suspend(() => {
			const newArchivedState = !(session.archived ?? false)
			sessionActions(user).archiveSession({ sessionId: session.id, archived: newArchivedState })
			showUndoToast({
				type: newArchivedState ? 'archive_session' : 'unarchive_session',
				entityId: session.id,
				title: newArchivedState ? 'Session Archived' : 'Session Un-archived',
				description: sessionTitle,
				onUndo: () => {
					sessionActions(user).archiveSession({ sessionId: session.id, archived: !newArchivedState })
				},
			})
			if (!newArchivedState) {
				return Effect.void
			}
			return session.task_id
				? navigate({ to: '/tasks/$taskId', params: { taskId: session.task_id } })
				: navigate({ to: '/sessions', search: { tab: 'sessions' } })
		}).pipe(Effect.as(Component.noop)),
)

const SetDraft = Command.make(
	'app/mobile/SetSessionDraft',
	{ args: { sessionId: Schema.String, value: Schema.String } },
	({ sessionId, value }) => setMobileDraft(sessionId, value).pipe(Effect.as(Component.noop)),
)

const DispatchMessage = Command.make(
	'app/mobile/DispatchSessionMessage',
	{
		args: {
			user: UserArg,
			sessionId: Schema.String,
			text: Schema.String,
			intent: Schema.Literals(['queue', 'send']),
		},
	},
	({ user, sessionId, text, intent }) =>
		dispatchMobileMessage(user, { sessionId, text, intent }).pipe(Effect.as(Message.CompletedDispatch({ intent }))),
)

const InterruptSession = Command.make(
	'app/mobile/InterruptSession',
	{ args: { user: UserArg, session: SessionArg, sessionId: Schema.String } },
	({ user, session, sessionId }) =>
		interruptMobileSession(user, { session, sessionId }).pipe(Effect.as(Component.noop)),
)

const ToggleBypass = Command.make(
	'app/mobile/ToggleBypass',
	{ args: { user: UserArg, session: SessionArg } },
	({ user, session }) => toggleMobileBypass(user, session).pipe(Effect.as(Component.noop)),
)

const ChangePermissionsMode = Command.make(
	'app/mobile/ChangePermissionsMode',
	{ args: { user: UserArg, session: SessionArg, mode: opaque<PermissionsModeNoBypass>() } },
	({ user, session, mode }) => changeMobilePermissionsMode(user, session, mode).pipe(Effect.as(Component.noop)),
)

const ToggleAutoAdvance = Command.make(
	'app/mobile/ToggleAutoAdvance',
	{
		args: {
			currentTask: opaque<TaskRow | undefined>(),
			authUserId: Schema.NullOr(Schema.String),
			userSettings: opaque<TaskUserSettingsRow | undefined>(),
			autoAdvanceConfig: opaque<Parameters<typeof toggleMobileAutoAdvance>[0]['autoAdvanceConfig']>(),
			taskSettings: opaque<Parameters<typeof toggleMobileAutoAdvance>[0]['taskSettings']>(),
		},
	},
	({ currentTask, authUserId, userSettings, autoAdvanceConfig, taskSettings }) =>
		Effect.suspend(() => {
			const sync = readBridge(SyncBridge)
			if (sync === null) {
				return Effect.die(new Error('useSync must be used within a SyncProvider'))
			}
			const { updateAutoAdvance } = taskSettingsActionsOf({
				task: currentTask,
				userId: authUserId ?? undefined,
				userSettings,
				taskUserSettingsCollection: sync.taskUserSettingsCollection,
				tasksCollection: sync.tasksCollection,
				api: { tasks: readApi().client.tasks },
			})
			return toggleMobileAutoAdvance({ currentTask, autoAdvanceConfig, taskSettings, updateAutoAdvance })
		}).pipe(Effect.as(Component.noop)),
)

const ChangeModel = Command.make(
	'app/mobile/ChangeSessionModel',
	{
		args: {
			user: UserArg,
			session: SessionArg,
			nextModel: Schema.String,
			isAgentSettingsLocked: Schema.Boolean,
			models: opaque<ModelRegistry>(),
		},
	},
	({ user, session, nextModel, isAgentSettingsLocked, models }) =>
		changeMobileModel(user, { session, nextModel, isAgentSettingsLocked, models }).pipe(Effect.as(Component.noop)),
)

const ChangeEffort = Command.make(
	'app/mobile/ChangeSessionEffort',
	{ args: { user: UserArg, session: SessionArg, effort: Schema.String } },
	({ user, session, effort }) => changeMobileEffort(user, session, effort).pipe(Effect.as(Component.noop)),
)

const CommitFastMode = Command.make(
	'app/mobile/CommitFastMode',
	{ args: { user: UserArg, session: SessionArg, next: Schema.Boolean } },
	({ user, session, next }) => commitMobileFastMode(user, session, next).pipe(Effect.as(Component.noop)),
)

const ConfirmFastMode = Command.make(
	'app/mobile/ConfirmFastMode',
	{ args: { user: UserArg, session: SessionArg, dontAskAgain: Schema.Boolean } },
	({ user, session, dontAskAgain }) =>
		confirmFastModeToggle(dontAskAgain, commitMobileFastMode(user, session, true)).pipe(Effect.as(Component.noop)),
)

const HideContextWarning = Command.make('app/mobile/HideContextWarning', { args: {} }, () =>
	hideMobileContextWarning().pipe(Effect.as(Component.noop)),
)

const OpenCodingAgentSetup = Command.make(
	'app/mobile/OpenCodingAgentSetup',
	{ args: { target: opaque<Parameters<typeof openMobileCodingAgentSetup>[0]>() } },
	({ target }) => openMobileCodingAgentSetup(target).pipe(Effect.as(Component.noop)),
)

const OpenDiagnostics = Command.make('app/mobile/OpenDiagnostics', { args: {} }, () =>
	openMobileDiagnostics().pipe(Effect.as(Component.noop)),
)

const UploadFile = Command.make(
	'app/mobile/UploadSessionFile',
	{
		args: {
			taskId: Schema.String,
			taskSlug: Schema.String,
			file: Schema.instanceOf(File),
			fileName: Schema.String,
		},
	},
	({ taskId, taskSlug, file, fileName }) =>
		uploadFile({ taskId, taskSlug, file, fileName }).pipe(
			Effect.map((outcome) => Message.CompletedUploadFile({ outcome })),
		),
)

// `handleSendCommentsAndResolve`: sends the drafted text and every unresolved comment of the task's artifacts, and only
// resolves them if the send actually dispatched.
const SendComments = Command.make(
	'app/mobile/SendSessionComments',
	{
		args: {
			text: Schema.String,
			send: opaque<SendToSession>(),
			threadsByArtifactId: opaque<Parameters<typeof resolveAllMobileTaskComments>[0]>(),
			sessionId: Schema.String,
		},
	},
	({ text, send, threadsByArtifactId, sessionId }) =>
		Effect.suspend(() => {
			if (!send(text)) {
				return Effect.succeed(Message.CompletedSendComments({ sent: false }))
			}
			return resolveAllMobileTaskComments(threadsByArtifactId).pipe(
				Effect.andThen(setMobileDraft(sessionId, '')),
				Effect.as(Message.CompletedSendComments({ sent: true })),
			)
		}),
)

const NotifySendBlocked = Command.make(
	'app/mobile/NotifySendBlocked',
	{ args: { message: Schema.String } },
	({ message }) => notifyMobileSendBlocked(message).pipe(Effect.as(Component.noop)),
)

// ===== Derived values =====

// What the page's hooks computed from their inputs, once per render or update.
const derive = (model: Model, sessionId: string) => {
	const { session, currentTask } = model
	const authUserId = model.auth.userId ?? undefined
	const sessionTitle = session?.title ?? session?.summary ?? session?.prompt ?? 'Session'
	const { hostDisplayName, isHostOffline } = sessionHostStatus({ snapshot: model.host, localDaemonEnabled: false })
	const taskSettings = taskSettingsOf(currentTask, authUserId, model.userSettings).settings
	const { canSendPrompt, canResolveApproval, canManageSession } = sessionPermissionsOf(
		session,
		authUserId,
		model.taskPermissions.effectivePermission,
		model.multiplayerPromptingEnabled,
		model.now,
	)
	const { events, toolResultsByKey, compactionSummaries, showSenderNames } = sessionEvents({
		eventsQueryData: model.eventRows === undefined ? undefined : [...model.eventRows],
		approvalsQueryData: model.approvalRows === undefined ? undefined : [...model.approvalRows],
		queuedMessageUserIds: model.queued.messages.map((message) => message.user_id),
		membersMap: model.members.membersMap,
	})
	const taskComments = mobileTaskCommentsOf({
		comments: model.comments,
		lastSeenByThread: model.lastSeenByThread,
		userId: model.user.userId,
	})
	const controls = mobileSessionControlsOf({
		session,
		currentTask,
		taskSettings,
		canSendPrompt,
		settings: model.settings,
		models: model.models,
		host: model.host,
		setupHost: model.setupHost,
		inputValue: model.inputValue,
		attachments: model.attachments,
		pendingUploadCount: model.pendingUploadCount,
		isSubmittingContinue: model.isSubmittingContinue,
	})
	const artifacts: MobileArtifactItem[] = model.dbArtifacts?.length
		? classifyDbArtifacts([...model.dbArtifacts], extractOperationsByFilename(events)).map((artifact) => ({
				artifactId: artifact.id ?? artifact.path,
				filename: artifact.path.split('/').pop() ?? artifact.path,
				category: artifact.categories[0] ?? 'unreferenced',
			}))
		: []
	return {
		session,
		sessionId,
		sessionTitle,
		authUserId,
		hostDisplayName,
		isHostOffline,
		taskSettings,
		canSendPrompt,
		canResolveApproval,
		canManageSession,
		events,
		toolResultsByKey,
		compactionSummaries,
		showSenderNames,
		taskComments,
		controls,
		artifacts,
		isDenying: !!model.denyingApproval,
	}
}
type Derived = ReturnType<typeof derive>

// The info row's sign-in and set-up buttons open the setup dialog on what `controls.errorAction` names.
const setupTargetOf = (derived: Derived) =>
	MobileErrorAction.$match(derived.controls.errorAction, {
		SignInToClaude: ({ target }) => target,
		SetUpCodex: ({ target }) => target,
		StartFailure: () => null,
		ShowDiagnostics: () => null,
		PlainError: () => null,
	})

// The hook's `sendMessageToSession(text)`: the guards, then the intent. It runs from the artifact drawer, which calls it
// with the text of a thread, so it acts at once and answers how the message went out.
const sendToSessionOf = (model: Model, derived: Derived): SendToSession => {
	const { user } = model
	return (text) =>
		MobileSendDecision.$match(
			mobileDirectSendDecisionOf({
				session: model.session,
				sessionId: derived.sessionId,
				text,
				canSendPrompt: derived.canSendPrompt,
				controls: derived.controls,
			}),
			{
				Ignored: () => false as const,
				Blocked: ({ message }) => {
					toast.error(message)
					return false as const
				},
				Dispatch: ({ sessionId, text: dispatched, intent }) => {
					// The action factory toasts a failure.
					void sessionActions(user)
						.continueV2({
							sessionId,
							messageId: uuidv7(),
							eventId: uuidv7(),
							text: dispatched,
							intent,
						})
						.isPersisted.promise.catch(() => {})
					return intent === 'queue' ? ('queued' as const) : ('sent' as const)
				},
			},
		)
}

// Wired mobile session detail page.
// Fetches events + approvals + artifacts. Composer, permissions and approval wiring live in the hooks' ports
// (useMobileSessionControls.ui, useMobileApprovalFlow.ui) so this component stays focused on data-to-props.
// Draw it as `WiredMobileSessionDetailPage(h, { props: { sessionId } })`.
export const WiredMobileSessionDetailPage = Html.component({
	name: 'WiredMobileSessionDetailPage',
	props: Schema.Struct({ sessionId: Schema.String }),
	model: PageModel,
	message: Message,
}).make({
	init: () => ({
		session: undefined,
		currentTask: undefined,
		auth: { userId: null, organizationId: null },
		user: NO_USER,
		members: { membersMap: new Map(), isLoading: true },
		host: NO_HOST,
		userSettings: undefined,
		taskPermissions: taskPermissionsOf(undefined, undefined, undefined, undefined),
		multiplayerPromptingEnabled: useSettingsStore.getState().orgSettings.multiplayerPromptingEnabled,
		now: Date.now(),
		eventRows: undefined,
		approvalRows: undefined,
		queued: NO_QUEUED,
		dbArtifacts: undefined,
		taskArtifacts: [],
		approvingApprovalId: null,
		denyingApproval: null,
		inputValue: '',
		settings: {
			defaultModel: useSettingsStore.getState().defaultModel,
			showSessionCosts: useSettingsStore.getState().showSessionCosts,
			contextWarningShown: isContextWarningShown(useSettingsStore.getState(), Date.now()),
		},
		models: BUNDLED_MODEL_REGISTRY,
		setupHost: null,
		comments: [],
		filenameByArtifactId: new Map(),
		lastSeenByThread: {},
		fastModeAcknowledged: useSettingsStore.getState().fastModeWarningAcknowledged,
		keybindingDisplays: readKeybindingDisplays(),
		attachments: [],
		pendingUploadCount: 0,
		reservedFileNames: [],
		isModelSelectorOpen: false,
		isEffortSelectorOpen: false,
		isSubmittingContinue: false,
		fastModePendingEnable: false,
		artifactsController: initialArtifactsControllerState,
		artifactContent: undefined,
	}),
	update: {
		ChangedSession: ($, { session }) => $.evolve({ session }),
		ChangedTask: ($, { task }) => $.evolve({ currentTask: task }),
		ChangedAuth: ($, { auth }) => $.evolve({ auth }),
		ChangedUser: ($, { user }) => $.evolve({ user }),
		ChangedMembers: ($, { members }) => $.evolve({ members }),
		ChangedHost: ($, { host }) => $.evolve({ host }),
		ChangedUserSettings: ($, { userSettings }) => $.evolve({ userSettings }),
		ChangedTaskPermissions: ($, { taskPermissions }) => $.evolve({ taskPermissions }),
		ChangedMultiplayerPrompting: ($, { enabled }) => $.evolve({ multiplayerPromptingEnabled: enabled }),
		TickedPromptingClock: ($, { now }) => $.evolve({ now }),
		ChangedEvents: ($, { rows }) => $.evolve({ eventRows: rows }),
		ChangedApprovals: ($, { rows }) => $.evolve({ approvalRows: rows }),
		ChangedQueued: ($, { queued }) => $.evolve({ queued }),
		ChangedArtifacts: ($, { artifacts }) => $.evolve({ dbArtifacts: artifacts }),
		ChangedTaskArtifacts: ($, { artifacts }) => $.evolve({ taskArtifacts: artifacts }),
		ChangedDenyingApproval: ($, { denyingApproval }) => $.evolve({ denyingApproval }),
		ChangedDraft: ($, { inputValue }) => $.evolve({ inputValue }),
		ChangedSettings: ($, { settings }) => $.evolve({ settings }),
		ChangedModels: ($, { models }) => $.evolve({ models }),
		ChangedSetupHost: ($, { setupHost }) => $.evolve({ setupHost }),
		ChangedComments: ($, { comments }) => $.evolve({ comments }),
		ChangedFilenames: ($, { filenameByArtifactId }) => $.evolve({ filenameByArtifactId }),
		ChangedCommentSeen: ($, { lastSeenByThread }) => $.evolve({ lastSeenByThread }),
		ChangedFastModeAcknowledged: ($, { acknowledged }) => $.evolve({ fastModeAcknowledged: acknowledged }),
		ChangedKeybindingDisplays: ($, { keybindingDisplays }) => $.evolve({ keybindingDisplays }),
		ChangedArtifactContent: ($, { content }) => $.evolve({ artifactContent: content }),
		ClickedBack: ($) => $.run(NavigateBack.make({ taskId: $.model.session?.task_id ?? null })),
		RequestedApprove: ($, { approvalId }) =>
			$.evolve({ approvingApprovalId: approvalId }).run(ApproveApproval.make({ approvalId })),
		RequestedApproveWithSuggestions: ($, { approvalId, applied }) =>
			$.evolve({ approvingApprovalId: approvalId }).run(
				ApproveApprovalWithSuggestions.make({ approvalId, applied }),
			),
		// `handleDeny` starts the feedback flow (composer deny mode), matching desktop.
		RequestedDeny: ($, { approvalId }) =>
			$.run(
				StartDeny.make({
					approvalId,
					events: derive($.model, $.props.sessionId).events,
				}),
			),
		CompletedApproval: ($, { approvalId }) =>
			$.evolve({ approvingApprovalId: (current) => clearedApprovingApprovalId(current, approvalId) }),
		RequestedQueuedSendNow: ($, { id }) =>
			$.run(SendQueuedNow.make({ user: $.model.user, sessionId: $.props.sessionId, queuedMessageId: id })),
		RequestedQueuedRemove: ($, { id }) =>
			$.run(RemoveQueuedMessage.make({ user: $.model.user, sessionId: $.props.sessionId, queuedMessageId: id })),
		ClickedSignInToClaude: ($) => {
			const target = setupTargetOf(derive($.model, $.props.sessionId))
			return target === null ? $.evolve({}) : $.run(OpenCodingAgentSetup.make({ target }))
		},
		ClickedSetUpCodex: ($) => {
			const target = setupTargetOf(derive($.model, $.props.sessionId))
			return target === null ? $.evolve({}) : $.run(OpenCodingAgentSetup.make({ target }))
		},
		ClickedShowDiagnostics: ($) => $.run(OpenDiagnostics.make({})),
		ClickedDismissContextWarning: ($) => $.run(HideContextWarning.make({})),
		ToggledBypass: ($) => $.run(ToggleBypass.make({ user: $.model.user, session: $.model.session })),
		PickedPermissionMode: ($, { mode }) =>
			$.run(ChangePermissionsMode.make({ user: $.model.user, session: $.model.session, mode })),
		ToggledAutoAdvance: ($) => {
			const derived = derive($.model, $.props.sessionId)
			return $.run(
				ToggleAutoAdvance.make({
					currentTask: $.model.currentTask,
					authUserId: derived.authUserId ?? null,
					userSettings: $.model.userSettings,
					autoAdvanceConfig: derived.controls.autoAdvanceConfig,
					taskSettings: derived.taskSettings,
				}),
			)
		},
		ToggledArchive: ($) => {
			const { session } = $.model
			if (!session) {
				return $.evolve({})
			}
			const derived = derive($.model, $.props.sessionId)
			return $.run(ToggleArchive.make({ user: $.model.user, session, sessionTitle: derived.sessionTitle }))
		},
		PickedFiles: ($, { files }) => {
			const taskId = $.model.session?.task_id ?? ''
			const taskSlug = $.model.currentTask?.slug ?? ''
			const plan = planFileUploads({
				files,
				artifactFileNames: $.model.taskArtifacts.map((artifact) => artifact.file_name),
				reservedFileNames: $.model.reservedFileNames,
			})
			const started = plan.uploads.filter(
				({ file }) => uploadDecision({ taskId, taskSlug, file }) === 'upload',
			).length
			let step = $.evolve({
				reservedFileNames: plan.reservedFileNames,
				pendingUploadCount: (count) => count + started,
			})
			for (const { file, fileName } of plan.uploads) {
				step = step.run(UploadFile.make({ taskId, taskSlug, file, fileName }))
			}
			return step
		},
		CompletedUploadFile: ($, { outcome }) =>
			UploadOutcome.$match(outcome, {
				Skipped: () => $.evolve({}),
				TooLarge: () => $.evolve({}),
				Uploaded: ({ mentionId, file }) =>
					$.evolve({
						pendingUploadCount: (count) => count - 1,
						attachments: (attachments) => withMobileAttachment(attachments, { mentionId, file }),
					}),
				AwaitingInsertion: () => $.evolve({ pendingUploadCount: (count) => count - 1 }),
				Failed: () => $.evolve({ pendingUploadCount: (count) => count - 1 }),
			}),
		UpdatedInput: ($, { value }) =>
			$.evolve({ inputValue: value }).run(SetDraft.make({ sessionId: $.props.sessionId, value })),
		// `handleComposerSend`: in deny mode the draft is the denial feedback, else the hook's `handleSend`.
		RequestedSend: ($) => {
			const { sessionId } = $.props
			const derived = derive($.model, sessionId)
			if (derived.isDenying) {
				return $.evolve({ inputValue: '' })
					.run(SubmitDeny.make({ message: $.model.inputValue.trim() }))
					.run(SetDraft.make({ sessionId, value: '' }))
			}
			return MobileSendDecision.$match(
				mobileSendDecisionOf({
					session: $.model.session,
					sessionId,
					inputValue: $.model.inputValue,
					attachments: $.model.attachments,
					controls: derived.controls,
				}),
				{
					Ignored: () => $.evolve({}),
					Blocked: ({ message }) => $.run(NotifySendBlocked.make({ message })),
					Dispatch: ({ sessionId: targetId, text, intent }) =>
						(intent === 'send'
							? $.evolve({ inputValue: '', attachments: [], isSubmittingContinue: true })
							: $.evolve({ inputValue: '', attachments: [] })
						)
							.run(DispatchMessage.make({ user: $.model.user, sessionId: targetId, text, intent }))
							.run(SetDraft.make({ sessionId, value: '' })),
				},
			)
		},
		CompletedDispatch: ($, { intent }) =>
			intent === 'send' ? $.evolve({ isSubmittingContinue: false }) : $.evolve({}),
		RemovedAttachment: ($, { id }) =>
			$.evolve({ attachments: (attachments) => withoutMobileAttachment(attachments, id) }),
		RequestedInterrupt: ($) =>
			$.run(
				InterruptSession.make({
					user: $.model.user,
					session: $.model.session,
					sessionId: $.props.sessionId,
				}),
			),
		CancelledDeny: ($) => $.run(CancelDeny.make({})),
		ClickedModel: ($) => $.evolve({ isModelSelectorOpen: true }),
		ClickedEffort: ($) => $.evolve({ isEffortSelectorOpen: true }),
		PickedModel: ($, { value }) => {
			const derived = derive($.model, $.props.sessionId)
			return $.run(
				ChangeModel.make({
					user: $.model.user,
					session: $.model.session,
					nextModel: value,
					isAgentSettingsLocked: derived.controls.isAgentSettingsLocked,
					models: $.model.models,
				}),
			)
		},
		RequestedModelSelectorOpenChange: ($, { open }) => $.evolve({ isModelSelectorOpen: open }),
		PickedEffort: ($, { value }) =>
			$.run(ChangeEffort.make({ user: $.model.user, session: $.model.session, effort: value })),
		RequestedEffortSelectorOpenChange: ($, { open }) => $.evolve({ isEffortSelectorOpen: open }),
		ToggledFastMode: ($, { next }) =>
			decideFastModeToggle($.model.fastModeAcknowledged, next) === 'warn'
				? $.evolve({ fastModePendingEnable: true })
				: $.run(CommitFastMode.make({ user: $.model.user, session: $.model.session, next })),
		RequestedFastModeWarningOpenChange: ($, { open }) => $.evolve({ fastModePendingEnable: open }),
		ConfirmedFastMode: ($, { dontAskAgain }) =>
			$.evolve({ fastModePendingEnable: false }).run(
				ConfirmFastMode.make({ user: $.model.user, session: $.model.session, dontAskAgain }),
			),
		RequestedSendComments: ($) => {
			const derived = derive($.model, $.props.sessionId)
			const formatted = formatMobileTaskComments({
				threadsByArtifactId: derived.taskComments.threadsByArtifactId,
				filenameByArtifactId: $.model.filenameByArtifactId,
				membersMap: $.model.members.membersMap,
			})
			if (!formatted) {
				return $.evolve({})
			}
			return $.run(
				SendComments.make({
					text: mobileCommentsMessageOf({
						formatted,
						inputValue: $.model.inputValue,
						attachments: $.model.attachments,
					}),
					send: sendToSessionOf($.model, derived),
					threadsByArtifactId: derived.taskComments.threadsByArtifactId,
					sessionId: $.props.sessionId,
				}),
			)
		},
		CompletedSendComments: ($, { sent }) => (sent ? $.evolve({ inputValue: '', attachments: [] }) : $.evolve({})),
		ClickedOpenArtifacts: ($) => $.evolve({ artifactsController: openedArtifactsController }),
		RequestedOpenArtifactSheet: ($) => $.evolve({ artifactsController: openedArtifactsController }),
		RequestedCloseArtifactSheet: ($) =>
			$.evolve({ artifactsController: closedArtifactsController, artifactContent: undefined }),
		PickedArtifact: ($, { artifactId }) =>
			$.evolve({
				artifactsController: (state) => pickedArtifact(state, artifactId),
				artifactContent: undefined,
			}),
		RequestedCloseArtifact: ($) => $.evolve({ artifactsController: closedArtifact, artifactContent: undefined }),
		PickedViewMode: ($, { mode }) => $.evolve({ artifactsController: (state) => pickedViewMode(state, mode) }),
	},
	subscriptions: ($) => {
		const { sessionId } = $.props
		const { session } = $.model
		const hostId = session?.host_id ?? null
		const taskId = session?.task_id ?? null
		const authUserId = $.model.auth.userId
		return [
			Subscription.make('session', [sessionId], ([id]) =>
				sessionRowsStream(id).pipe(Stream.map((read) => Message.ChangedSession({ session: read.data?.[0] }))),
			),
			Subscription.make('task', [taskId], ([id]) =>
				taskRowsStream(id).pipe(Stream.map((read) => Message.ChangedTask({ task: read.data?.[0] }))),
			),
			Subscription.make(
				'auth',
				sessionHostAuthStream().pipe(Stream.map((auth) => Message.ChangedAuth({ auth }))),
			),
			Subscription.make('user-info', userInfoStream().pipe(Stream.map((user) => Message.ChangedUser({ user })))),
			Subscription.make(
				'org-members',
				orgMembersStream().pipe(Stream.map((members) => Message.ChangedMembers({ members }))),
			),
			Subscription.make(
				'host',
				[hostId, session?.organization_id ?? null, session?.created_by ?? null],
				([host_id, organization_id, created_by]) =>
					sessionHostStateStream({ host_id, organization_id, created_by }).pipe(
						Stream.map((host) => Message.ChangedHost({ host })),
					),
			),
			Subscription.make('task-user-settings', [taskId, authUserId], ([id, userId]) =>
				taskUserSettingsStream(id ?? undefined, userId ?? undefined).pipe(
					Stream.map((read) => Message.ChangedUserSettings({ userSettings: read.data?.[0] })),
				),
			),
			Subscription.make(
				'task-permissions',
				[taskId, session?.resource_owner_user_id ?? null, authUserId],
				([id, ownerId, userId]) =>
					taskPermissionsStream(
						id && ownerId ? { id, resource_owner_user_id: ownerId } : undefined,
						userId ?? undefined,
					).pipe(Stream.map((taskPermissions) => Message.ChangedTaskPermissions({ taskPermissions }))),
			),
			Subscription.make(
				'multiplayer-prompting-enabled',
				zustandStream(useSettingsStore, (state) => state.orgSettings.multiplayerPromptingEnabled).pipe(
					Stream.map((enabled) => Message.ChangedMultiplayerPrompting({ enabled })),
				),
			),
			Subscription.make(
				'prompting-now',
				[session?.multiplayer_prompting_expires_at?.toString() ?? null],
				([expiresAt]) =>
					multiplayerPromptingNowStream(expiresAt === null ? null : BigInt(expiresAt)).pipe(
						Stream.map((now) => Message.TickedPromptingClock({ now })),
					),
			),
			Subscription.make('events', [sessionId], ([id]) =>
				eventRowsStream(id).pipe(Stream.map((read) => Message.ChangedEvents({ rows: read.data }))),
			),
			Subscription.make('approvals', [sessionId], ([id]) =>
				approvalRowsStream(id).pipe(Stream.map((read) => Message.ChangedApprovals({ rows: read.data }))),
			),
			Subscription.make('queued-messages', [sessionId], ([id]) =>
				sessionQueuedMessagesStream(id).pipe(Stream.map((queued) => Message.ChangedQueued({ queued }))),
			),
			Subscription.make('artifacts', [taskId], ([id]) =>
				artifactRowsStream(id).pipe(Stream.map((read) => Message.ChangedArtifacts({ artifacts: read.data }))),
			),
			Subscription.make('task-artifacts', [taskId], ([id]) =>
				taskArtifactsStream(id ?? undefined).pipe(
					Stream.map((artifacts) => Message.ChangedTaskArtifacts({ artifacts })),
				),
			),
			Subscription.make(
				'denying-approval',
				denyingApprovalStream().pipe(
					Stream.map((denyingApproval) => Message.ChangedDenyingApproval({ denyingApproval })),
				),
			),
			Subscription.make('draft', [sessionId], ([id]) =>
				mobileDraftStream(id).pipe(
					Stream.map((draft: MobileDraftContent) =>
						Message.ChangedDraft({ inputValue: mobileInputValueOf(draft) }),
					),
				),
			),
			Subscription.make(
				'controls-settings',
				mobileControlsSettingsStream().pipe(Stream.map((settings) => Message.ChangedSettings({ settings }))),
			),
			Subscription.make('host-models', [hostId], ([id]) =>
				hostModelRegistryStream(id).pipe(Stream.map((models) => Message.ChangedModels({ models }))),
			),
			Subscription.make('setup-host', [hostId], ([id]) =>
				codingAgentSetupHostStream(id).pipe(Stream.map((setupHost) => Message.ChangedSetupHost({ setupHost }))),
			),
			Subscription.make('task-comments', [taskId], ([id]) =>
				mobileTaskCommentRowsStream(id).pipe(Stream.map((comments) => Message.ChangedComments({ comments }))),
			),
			Subscription.make('task-artifact-names', [taskId], ([id]) =>
				mobileTaskArtifactNamesStream(id).pipe(
					Stream.map((filenameByArtifactId) => Message.ChangedFilenames({ filenameByArtifactId })),
				),
			),
			Subscription.make(
				'comment-seen',
				mobileCommentSeenStream().pipe(
					Stream.map((lastSeenByThread) => Message.ChangedCommentSeen({ lastSeenByThread })),
				),
			),
			Subscription.make(
				'fast-mode-guard',
				fastModeWarningAcknowledgedStream().pipe(
					Stream.map((acknowledged) => Message.ChangedFastModeAcknowledged({ acknowledged })),
				),
			),
			Subscription.make(
				'keybinding-displays',
				keybindingDisplaysStream().pipe(
					Stream.map((keybindingDisplays) => Message.ChangedKeybindingDisplays({ keybindingDisplays })),
				),
			),
			Subscription.make('artifact-content', [$.model.artifactsController.selectedArtifactId], ([artifactId]) =>
				artifactContentStream(artifactId).pipe(
					Stream.map(({ artifact }) =>
						Message.ChangedArtifactContent({ content: artifact?.content ?? undefined }),
					),
				),
			),
		]
	},
	view: (h, model) => {
		const { sessionId } = h.props
		const derived = derive(model, sessionId)
		const { session, controls, canSendPrompt } = derived
		const unreadArtifactIds = derived.taskComments.unreadArtifactIds
		const sendToSession = sendToSessionOf(model, derived)

		const { trigger, sheet } = WiredMobileArtifactsController(h, {
			artifacts: derived.artifacts.map((artifact) => ({
				...artifact,
				hasUnreadComments: unreadArtifactIds.has(artifact.artifactId),
			})),
			unreadCount: derived.taskComments.unreadCount,
			state: model.artifactsController,
			selectedArtifactContent: model.artifactContent,
			onSendToSession: sendToSession,
			messages: {
				ClickedOpenArtifacts: Message.ClickedOpenArtifacts(),
				RequestedOpenArtifactSheet: Message.RequestedOpenArtifactSheet(),
				RequestedCloseArtifactSheet: Message.RequestedCloseArtifactSheet(),
				PickedArtifact: (artifactId) => Message.PickedArtifact({ artifactId }),
				RequestedCloseArtifact: Message.RequestedCloseArtifact(),
				PickedViewMode: (mode) => Message.PickedViewMode({ mode }),
			},
		})

		// Messages queued while the session is running (same data + actions as desktop's SessionQueuedMessages). Compact
		// mobile presentation with send-now + remove.
		const queuedMessages = model.queued.messages.map((message) => ({
			id: message.id,
			content: message.content,
			sender: message.user_id ? getSenderPresentation(model.members.membersMap.get(message.user_id)) : undefined,
			showSenderName: derived.showSenderNames,
		}))

		return MobileSessionDetailPage(h, {
			sessionId,
			sessionTitle: derived.sessionTitle,
			sessionHostName: derived.hostDisplayName,
			isSessionHostOffline: derived.isHostOffline,
			onBack: Message.ClickedBack(),
			events: derived.events,
			toolResultsByKey: derived.toolResultsByKey,
			compactionSummaries: derived.compactionSummaries,
			workingDir: session?.working_directory ?? undefined,
			onApprove: (approvalId) => Message.RequestedApprove({ approvalId }),
			onDeny: (approvalId) => Message.RequestedDeny({ approvalId }),
			onApproveWithSuggestions: (approvalId, applied) =>
				Message.RequestedApproveWithSuggestions({ approvalId, applied }),
			approvalActionsHidden: !derived.canResolveApproval || derived.isHostOffline,
			showSenderNames: derived.showSenderNames,
			approvingApprovalId: model.approvingApprovalId,
			denyingApprovalId: model.denyingApproval?.id ?? null,
			onCancelDeny: Message.CancelledDeny(),
			queuedMessages,
			onQueuedSendNow: canSendPrompt ? (id) => Message.RequestedQueuedSendNow({ id }) : undefined,
			onQueuedRemove: canSendPrompt ? (id) => Message.RequestedQueuedRemove({ id }) : undefined,
			composer: WiredMobileSessionComposer(h, {
				session,
				canSendPrompt,
				controls,
				state: {
					inputValue: model.inputValue,
					attachments: model.attachments,
					pendingUploadCount: model.pendingUploadCount,
					isModelSelectorOpen: model.isModelSelectorOpen,
					isEffortSelectorOpen: model.isEffortSelectorOpen,
					fastModePendingEnable: model.fastModePendingEnable,
				},
				isDenying: derived.isDenying,
				commentsUnresolvedCount: derived.taskComments.unresolvedCount,
				archiveShortcutKeys: shortcutKeycaps(model.keybindingDisplays.archive),
				showArchive: derived.canManageSession,
				messages: {
					ClickedSignInToClaude: Message.ClickedSignInToClaude(),
					ClickedSetUpCodex: Message.ClickedSetUpCodex(),
					ClickedShowDiagnostics: Message.ClickedShowDiagnostics(),
					ClickedDismissContextWarning: Message.ClickedDismissContextWarning(),
					ToggledBypass: Message.ToggledBypass(),
					PickedPermissionMode: (mode) => Message.PickedPermissionMode({ mode }),
					ToggledAutoAdvance: Message.ToggledAutoAdvance(),
					ToggledArchive: Message.ToggledArchive(),
					PickedFiles: (files) => Message.PickedFiles({ files }),
					UpdatedInput: (value) => Message.UpdatedInput({ value }),
					RequestedSend: Message.RequestedSend(),
					RemovedAttachment: (id) => Message.RemovedAttachment({ id }),
					RequestedInterrupt: Message.RequestedInterrupt(),
					CancelledDeny: Message.CancelledDeny(),
					ClickedModel: Message.ClickedModel(),
					ClickedEffort: Message.ClickedEffort(),
					ToggledFastMode: (next) => Message.ToggledFastMode({ next }),
					RequestedSendComments: Message.RequestedSendComments(),
					PickedModel: (value) => Message.PickedModel({ value }),
					RequestedModelSelectorOpenChange: (open) => Message.RequestedModelSelectorOpenChange({ open }),
					PickedEffort: (value) => Message.PickedEffort({ value }),
					RequestedEffortSelectorOpenChange: (open) => Message.RequestedEffortSelectorOpenChange({ open }),
					RequestedFastModeWarningOpenChange: (open) => Message.RequestedFastModeWarningOpenChange({ open }),
					ConfirmedFastMode: (dontAskAgain) => Message.ConfirmedFastMode({ dontAskAgain }),
				},
			}),
			artifactTrigger: trigger ? [trigger] : undefined,
			artifactSheet: [sheet],
		})
	},
})
