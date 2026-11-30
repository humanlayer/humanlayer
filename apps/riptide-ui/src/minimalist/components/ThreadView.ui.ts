import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Session } from '@humanlayer/db/tables/sessions'
import type { Task } from '@humanlayer/db/tables/tasks'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Queue, Schema, Stream } from 'effect'
import { ArrowDown, PanelRight } from 'lucide'

import { TaskDiffProvider } from '@/components/diffs/task-diff-context.ui'
import { TaskDiffScope, TaskDiffVisibilityStoreProvider } from '@/components/diffs/TaskDiffScope.ui'
import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { readApi } from '@/effect-ui/query.ui'
import {
	agentCommandDiscoveryEnabledStream,
	agentSlashCommandRowsStream,
	discoverWorkspaceAgentCommandsStream,
	settleWorkspacePath,
} from '@/hooks/live-queries/use-agent-slash-commands.ui'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { sharedResponseOptionsOf } from '@/hooks/session-detail/use-response-editor-collaboration.ui'
import { useDraftsStore } from '@/hooks/stores/draftsStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { useUnreadStore } from '@/hooks/stores/unreadStore'
import { localHostIdStream } from '@/hooks/use-colocated.ui'
import { multiplayerPromptingNowStream } from '@/hooks/useMultiplayerPromptingNow.ui'
import { type TaskPermissions, signedInTaskPermissionsStream, taskPermissionsOf } from '@/hooks/useTaskPermissions.ui'
import { userInfoStream } from '@/hooks/useUserInfo.ui'
import { AskCard, type PendingApproval } from '@/minimalist/components/AskCard.ui'
import { WiredUserAvatar } from '@/minimalist/components/Avatar.ui'
import { ForkDialog, HandoffDialog } from '@/minimalist/components/BranchDialogs.ui'
import { ChapterMenu } from '@/minimalist/components/ChapterMenu.ui'
import { Composer } from '@/minimalist/components/Composer.ui'
import { EnvironmentMenu } from '@/minimalist/components/EnvironmentMenu.ui'
import { NextStepCard } from '@/minimalist/components/NextStepCard.ui'
import { PromptAccessDialog, SharingPill } from '@/minimalist/components/PromptAccessDialog.ui'
import { QueueHeader, QueuedMessage } from '@/minimalist/components/QueuedMessage.ui'
import { DiffStat } from '@/minimalist/components/ReviewPanel.ui'
import { ReadOnlyNotice, SessionNotice } from '@/minimalist/components/SessionNotice.ui'
import { SharedComposer } from '@/minimalist/components/SharedComposer.ui'
import { SidePanel } from '@/minimalist/components/SidePanel.ui'
import { ThreadActions } from '@/minimalist/components/ThreadActions.ui'
import { Transcript } from '@/minimalist/components/Transcript.ui'
import { WorkspaceSetup } from '@/minimalist/components/WorkspaceSetup.ui'
import { isMultiplayerThread } from '@/minimalist/lib/access'
import {
	isGrantedPrompter,
	multiplayerPromptingEnabledStream,
	promptSharingKeys,
	promptSharingOf,
	sessionAccessOf,
	sessionTaskOf,
	sharingClockStream,
	sharingWindowKeys,
} from '@/minimalist/lib/access.ui'
import { withAttachments } from '@/minimalist/lib/attachments'
import { canReview, type HostView } from '@/minimalist/lib/data'
import {
	artifactsOfTaskStream,
	hostRowStream,
	hostViewOf,
	resumeCheckStream,
	sessionThreadFrom,
	slashCommandsOf,
	taskRowStream,
	threadApprovalsStream,
	threadEventsStream,
	threadQueuedStream,
	threadSessionStream,
} from '@/minimalist/lib/data.ui'
import { plural } from '@/minimalist/lib/format'
import { hostClockStream } from '@/minimalist/lib/host-clock.ui'
import {
	type ModelCatalog,
	type ModelOption,
	modelCatalog,
	type ComposerSettings,
	sessionSettings,
} from '@/minimalist/lib/models'
import { contextUsage, type SendIntent, sendToSession } from '@/minimalist/lib/send'
import { askAgentEffect } from '@/minimalist/lib/send.ui'
import { sessionName } from '@/minimalist/lib/session-name'
import { changeSessionSettings, sessionHandoffBlocked } from '@/minimalist/lib/session-settings.ui'
import { shortcutHint } from '@/minimalist/lib/shortcuts'
import { isBusy, statusAnnouncement } from '@/minimalist/lib/status'
import type { TaskNavigationSearch } from '@/minimalist/lib/task-navigation'
import { openTaskTab, taskNavigationSearchStream } from '@/minimalist/lib/task-navigation.ui'
import type { PanelTab } from '@/minimalist/lib/thread-panel'
import { freshWork } from '@/minimalist/lib/thread-panel'
import {
	initialThreadPanel,
	openThreadPanel,
	syncThreadPanel,
	threadPanelRouteStream,
	toggleThreadPanel,
	type ThreadPanelRoute,
	ThreadPanelState,
} from '@/minimalist/lib/thread-panel.ui'
import type { ThreadRequest } from '@/minimalist/lib/thread-requests'
import { threadRequestStream } from '@/minimalist/lib/thread-requests.ui'
import { buildTurns, type EventRow, type Turn } from '@/minimalist/lib/transcript'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'
import type { Attachment } from '@/minimalist/lib/use-attachments'
import {
	AttachmentList,
	attachmentsBlocked,
	attachmentsMetadata,
	attachmentUploadFailedMessage,
	canRetryAttachment,
	markAttachmentUploading,
	PrepareAttachments,
	type PreparedAttachments,
	previewsOf,
	ReleasePreviewsOnLeave,
	removeAttachment,
	RevokePreviews,
	settleAttachment,
	UploadAttachment,
	type UploadResult,
} from '@/minimalist/lib/use-attachments.ui'
import { StickToBottom } from '@/minimalist/lib/use-stick-to-bottom.ui'
import { getTextFromContent } from '@/utils/tiptap-content'

type SessionRead = Stream.Success<ReturnType<typeof threadSessionStream>>
type EventsRead = Stream.Success<ReturnType<typeof threadEventsStream>>
type ApprovalsRead = Stream.Success<ReturnType<typeof threadApprovalsStream>>
type QueuedRead = Stream.Success<ReturnType<typeof threadQueuedStream>>
type TaskRead = Stream.Success<ReturnType<typeof taskRowStream>>
type SlashRows = Stream.Success<ReturnType<typeof agentSlashCommandRowsStream>>
type Thread = ReturnType<typeof sessionThreadFrom>
type SlashCommands = ReturnType<typeof slashCommandsOf>

const NO_ARTIFACTS: ReadonlyArray<TaskArtifact> = []

const NO_FILES: ReadonlyArray<Attachment> = []

const NO_TURNS: ReadonlyArray<Turn> = []

// A live read that has not delivered yet: the hook's first render, before its rows arrive.
const pending = <A extends { readonly isReady: boolean }>(read: A): A => ({ ...read, isReady: false })

const Files = Schema.Array(Schema.instanceOf(File))

const Denying = Schema.Struct({ approvalId: Schema.String, what: Schema.String })

const Outgoing = Schema.Struct({ text: Schema.String, after: Schema.Number })

const ForkFrom = Schema.Struct({ id: Schema.String, text: Schema.String })

const Intent = Schema.Literals(['send', 'queue', 'interrupt_and_send'])

const Access = Schema.Struct({
	userId: Schema.UndefinedOr(Schema.String),
	permissions: opaque<TaskPermissions>(),
})

const PanelSearch = opaque<TaskNavigationSearch>()

export const ThreadViewProps = Schema.Struct({
	sessionId: Schema.String,
	workspaceFocused: Schema.optional(Schema.Boolean),
	taskManaged: Schema.optional(Schema.Boolean),
	visible: Schema.optional(Schema.Boolean),
})
export type ThreadViewProps = typeof ThreadViewProps.Type

export const ThreadViewMessage = UiSchema.TaggedEnum({
	ChangedSession: { read: opaque<SessionRead>() },
	ChangedEvents: { read: opaque<EventsRead>() },
	ChangedApprovals: { read: opaque<ApprovalsRead>() },
	ChangedQueued: { read: opaque<QueuedRead>() },
	ChangedTask: { read: opaque<TaskRead>() },
	ChangedArtifacts: { artifacts: opaque<ReadonlyArray<TaskArtifact>>() },
	ChangedHost: { host: Schema.NullOr(opaque<HostView>()) },
	ChangedAccess: { access: Access },
	ChangedPromptingEnabled: { enabled: Schema.Boolean },
	ChangedDbOrganization: { dbOrganizationId: Schema.UndefinedOr(Schema.String) },
	TickedAccessClock: { now: Schema.Number },
	TickedSharingClock: { now: Schema.Number },
	TickedOptionsClock: { now: Schema.Number },
	ChangedDraft: { text: Schema.String },
	StoredDraft: {},
	ChangedDiscoveryEnabled: { enabled: Schema.Boolean },
	ChangedSlashRows: { read: opaque<SlashRows>() },
	SettledWorkspacePath: { path: Schema.String },
	ChangedPanelRoute: { route: opaque<ThreadPanelRoute>() },
	ChangedNavigationSearch: { search: PanelSearch },
	ChangedPanelOpen: { panelOpen: Schema.Boolean },
	ChangedAway: { away: Schema.Boolean },
	ClickedJumpToLatest: {},
	RequestedThread: { request: opaque<ThreadRequest>() },
	RequestedMarkRead: {},
	UpdatedDraft: { value: Schema.String },
	RequestedSubmit: {},
	RequestedInterruptAndSend: {},
	RequestedSendShared: {
		text: Schema.String,
		interrupt: Schema.Boolean,
		settle: opaque<(accepted: boolean) => void>(),
	},
	SucceededSubmit: { denied: Schema.Boolean },
	FailedSubmit: { before: Schema.String, restoreDraft: Schema.Boolean },
	RequestedStop: {},
	SettledStop: { ok: Schema.Boolean },
	RequestedCompact: {},
	SettledCompact: {},
	RequestedChangeSettings: { settings: opaque<ComposerSettings>() },
	RequestedHandoff: { model: opaque<ModelOption>() },
	RequestedClearDenial: {},
	RequestedAddFiles: { files: Files },
	RequestedRetryAttachment: { entry: opaque<Attachment>() },
	RequestedRemoveAttachment: { id: Schema.String },
	PreparedFiles: { prepared: opaque<PreparedAttachments>() },
	FinishedUpload: { result: opaque<UploadResult>() },
	RequestedManageSharing: {},
	RequestedCloseSharing: {},
	RequestedDenyWithFeedback: { approvalId: Schema.String, what: Schema.String },
	RequestedFork: { id: Schema.String, text: Schema.String },
	RequestedCloseFork: {},
	RequestedCloseHandoff: {},
	RequestedToast: { text: Schema.String },
	RequestedOpenPanel: { tab: opaque<PanelTab>(), file: Schema.optional(Schema.String) },
	RequestedTogglePanel: {},
})
export type ThreadViewMessage = typeof ThreadViewMessage.Type

// -- Commands ----------------------------------------------------------------------------------------------------------

// `setDraft(next)`: the text goes to the drafts store the other composers use; an empty string removes the draft.
export const StoreDraft = Command.make(
	'app/minimalist/ThreadView/StoreDraft',
	{ args: { key: Schema.String, text: Schema.String } },
	({ key, text }) =>
		Effect.sync(() => {
			const { setDraft, clearDraft } = useDraftsStore.getState()
			if (text) {
				setDraft(key, text)
			} else {
				clearDraft(key)
			}
			return ThreadViewMessage.StoredDraft()
		}),
)

// `setDraft((current) => current || before)`: a failed send puts the text back unless the person typed since.
export const RestoreDraft = Command.make(
	'app/minimalist/ThreadView/RestoreDraft',
	{ args: { key: Schema.String, before: Schema.String } },
	({ key, before }) =>
		Effect.sync(() => {
			const { drafts, setDraft, clearDraft } = useDraftsStore.getState()
			const text = getTextFromContent(drafts[key] ?? null) || before
			if (text) {
				setDraft(key, text)
			} else {
				clearDraft(key)
			}
			return Component.noop
		}),
)

// Reading the session clears its unread dot, including turns that finish while it's open.
const MarkRead = Command.make(
	'app/minimalist/ThreadView/MarkRead',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) => Effect.sync(() => useUnreadStore.getState().markRead(sessionId)).pipe(Effect.as(Component.noop)),
)

// `submit`'s round trip: the denial's feedback, or the message. `settle` answers the shared composer's `send` promise.
export const SubmitMessage = Command.make(
	'app/minimalist/ThreadView/SubmitMessage',
	{
		args: {
			sessionId: Schema.String,
			text: Schema.String,
			intent: Intent,
			approvalId: Schema.NullOr(Schema.String),
			before: Schema.String,
			restoreDraft: Schema.Boolean,
			settle: Schema.UndefinedOr(opaque<(accepted: boolean) => void>()),
		},
	},
	({ sessionId, text, intent, approvalId, before, restoreDraft, settle }) =>
		Effect.tryPromise({
			try: async () => {
				const api = readApi().client
				if (approvalId !== null) {
					await api.approvals.resolve({ approvalId, decision: 'deny', comment: text })
				} else {
					await sendToSession(api, sessionId, text, intent)
				}
			},
			catch: () => 'failed' as const,
		}).pipe(
			Effect.match({
				onSuccess: () => {
					settle?.(true)
					return ThreadViewMessage.SucceededSubmit({ denied: approvalId !== null })
				},
				onFailure: () => {
					settle?.(false)
					return ThreadViewMessage.FailedSubmit({ before, restoreDraft })
				},
			}),
		),
)

// The shared prompt's `send` was refused before it went out: it answers the promise at once.
export const RefuseSend = Command.make(
	'app/minimalist/ThreadView/RefuseSend',
	{ args: { settle: opaque<(accepted: boolean) => void>() } },
	({ settle }) => Effect.sync(() => settle(false)).pipe(Effect.as(Component.noop)),
)

const ChangeSettings = Command.make(
	'app/minimalist/ThreadView/ChangeSettings',
	{ args: { sessionId: Schema.String, settings: opaque<ComposerSettings>() } },
	({ sessionId, settings }) => changeSessionSettings(sessionId, settings).pipe(Effect.as(Component.noop)),
)

export const StopAgent = Command.make(
	'app/minimalist/ThreadView/StopAgent',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) =>
		Effect.tryPromise(() => readApi().client.sessions.interrupt({ sessionId })).pipe(
			Effect.match({
				onSuccess: () => ThreadViewMessage.SettledStop({ ok: true }),
				onFailure: () => ThreadViewMessage.SettledStop({ ok: false }),
			}),
		),
)

const CompactSession = Command.make(
	'app/minimalist/ThreadView/CompactSession',
	{ args: { sessionId: Schema.String, running: Schema.Boolean } },
	({ sessionId, running }) =>
		askAgentEffect({
			sessionId,
			text: '/compact',
			running,
			toast: {
				sent: 'Compacting the session',
				queued: 'Compact queued. It runs when the agent finishes.',
				failed: 'Could not compact the session. Try again when the agent finishes.',
			},
		}).pipe(Effect.as(ThreadViewMessage.SettledCompact())),
)

// After a denial's feedback is asked for, the composer takes focus once it has drawn.
const FocusComposer = Command.make('app/minimalist/ThreadView/FocusComposer', {}, () =>
	Effect.promise(
		() =>
			new Promise<void>((resolve) => {
				requestAnimationFrame(() => {
					requestAnimationFrame(() => {
						document.querySelector<HTMLElement>('.dock textarea[aria-label="Message the agent"]')?.focus()
						resolve()
					})
				})
			}),
	).pipe(Effect.as(Component.noop)),
)

const OpenTab = Command.make(
	'app/minimalist/ThreadView/OpenTab',
	{
		args: {
			taskId: Schema.NullOr(Schema.String),
			sessionId: Schema.String,
			search: PanelSearch,
			tab: opaque<PanelTab>(),
			file: Schema.optional(Schema.String),
		},
	},
	({ taskId, sessionId, search, tab, file }) =>
		openTaskTab({ taskId, sessionId, search, tab, file }).pipe(Effect.as(Component.noop)),
)

// -- Mounts ------------------------------------------------------------------------------------------------------------

// `workspaceRef`: the setup block scrolls into view when it is drawn focused, and again when the page asks to focus it.
const ScrollWorkspaceIntoView = Mount.makeStream(
	'app/minimalist/ThreadView/ScrollWorkspaceIntoView',
	{ args: { focused: Schema.Boolean } },
	(node: HTMLElement, args, changes) =>
		Stream.callback<Component.Noop>(
			Effect.fnUntraced(function* () {
				const state = { focused: false }
				const sync = (focused: boolean) => {
					if (focused && !state.focused) {
						node.scrollIntoView({ block: 'center' })
					}
					state.focused = focused
				}
				sync(args.focused)
				yield* Stream.runForEach(changes, (next) => Effect.sync(() => sync(next.focused))).pipe(
					Effect.forkScoped,
				)
			}),
		),
)

// -- What the page derives ---------------------------------------------------------------------------------------------

type ThreadModel = {
	readonly thread: Thread
	readonly taskRead: TaskRead
	readonly host: HostView | null
	readonly access: typeof Access.Type
	readonly promptingEnabled: boolean
	readonly accessNow: number
	readonly turns: ReadonlyArray<Turn>
	readonly denying: typeof Denying.Type | null
	readonly outgoing: typeof Outgoing.Type | null
}

const pickOf = <A>(value: A | undefined | null): A | null => value ?? null

// Every value the React render computed on the way to its markup.
const derive = (model: ThreadModel) => {
	const { thread, host, turns } = model
	const { session, pendingApprovals, queued } = thread
	const task: Task | null = pickOf(model.taskRead.data?.[0])
	const taskId = session?.task_id ?? null
	const running = session ? isBusy(session.status) : false
	const settingUp = session?.status === 'waiting_for_workspace'
	const hostOffline = session !== null && host !== null && !host.online && session.status !== 'draft'
	const { canSendPrompt, canResolveApproval, canManageSession } = sessionAccessOf(
		session ?? undefined,
		model.access.userId,
		model.access.permissions,
		model.promptingEnabled,
		model.accessNow,
	)
	const canFork =
		session !== null &&
		canSendPrompt &&
		!hostOffline &&
		!running &&
		['claude', 'codelayer', 'fold'].includes(session.coding_agent)
	// ⌘Y forks from the latest message you sent; the first message has nothing before it to keep.
	const userTurnList = turns.filter((turn) => turn.kind === 'user')
	const forkTarget = userTurnList.slice(1).at(-1) ?? null
	const userTurns = userTurnList.length
	const showOutgoing = model.outgoing !== null && userTurns <= model.outgoing.after
	const catalog: ModelCatalog = modelCatalog(host?.host)
	const handoffBlocked = sessionHandoffBlocked(session, canManageSession, host !== null && !host.online)
	return {
		session,
		pendingApprovals,
		queued,
		task,
		taskId,
		running,
		settingUp,
		hostOffline,
		canSendPrompt,
		canResolveApproval,
		canManageSession,
		canFork,
		forkTarget,
		userTurns,
		showOutgoing,
		catalog,
		handoffBlocked,
	}
}

// `useThreadPanel`'s results: its state after the adjustments of a render, whether the panel shows, and its tab.
const panelOf = (input: {
	readonly panel: ThreadPanelState
	readonly route: ThreadPanelRoute
	readonly artifacts: ReadonlyArray<TaskArtifact>
	readonly task: Task | null
	readonly events: ReadonlyArray<EventRow>
	readonly panelOpen: boolean
}) => {
	const synced = syncThreadPanel(input.panel, input)
	const preferred = freshWork(
		input.events,
		input.artifacts,
		synced.openedAt,
		input.task !== null && canReview(input.task),
	)
	return { panel: synced, preferred, request: synced.request }
}

const showPanelOf = (input: {
	readonly panel: ThreadPanelState
	readonly preferred: PanelTab | null
	readonly task: Task | null
	readonly panelOpen: boolean
}): boolean =>
	input.task !== null &&
	(input.panelOpen || ((input.panel.request?.tab ?? input.preferred) !== null && !input.panel.dismissed))

// `useDraft`'s text from the drafts store.
const draftOf = (key: string): string => getTextFromContent(useDraftsStore.getState().drafts[key] ?? null)

// `useHost(hostId, daemonUserId)`: the host row, rated against the clock, the local host id and the API's own check
// after a wake.
const hostViewStream = (hostId: string | null, daemonUserId: string | null): Stream.Stream<HostView | null> =>
	Stream.zipLatestAll(
		hostRowStream(hostId, daemonUserId),
		localHostIdStream(),
		hostClockStream(),
		hostClockStream().pipe(
			Stream.map((clock) => clock.resumedAt),
			Stream.changes,
			Stream.switchMap(resumeCheckStream),
		),
	).pipe(Stream.map(([read, localHostId, clock, checked]) => hostViewOf(read, clock, checked, localHostId)))

// The text of the composer's placeholder: what the person can do now.
const composerPlaceholder = (state: {
	readonly denying: boolean
	readonly hostOffline: boolean
	readonly hostName?: string | undefined
	readonly running: boolean
	readonly settingUp: boolean
}) => {
	if (state.denying) {
		return 'Tell the agent what to do instead'
	}
	if (state.hostOffline) {
		return `${state.hostName ?? 'The host'} is offline — send once it's back`
	}
	if (state.settingUp) {
		return 'Queue a message. It sends after setup succeeds.'
	}
	if (state.running) {
		return 'Queue a follow-up. It sends when the agent finishes.'
	}
	return 'Ask for follow-up changes'
}

const sharingBlockedOf = (canManageSession: boolean, enabled: boolean): string | null => {
	if (!canManageSession) {
		return 'Only the session owner can change this'
	}
	return enabled ? null : 'An admin turned this off for your organization'
}

// -- The page ----------------------------------------------------------------------------------------------------------

const ThreadViewDef = Html.component({
	name: 'MinimalistThreadView',
	props: ThreadViewProps,
	model: Schema.Struct({
		sessionRead: opaque<SessionRead>(),
		eventsRead: opaque<EventsRead>(),
		approvalsRead: opaque<ApprovalsRead>(),
		queuedRead: opaque<QueuedRead>(),
		thread: opaque<Thread>(),
		turns: opaque<ReadonlyArray<Turn>>(),
		taskRead: opaque<TaskRead>(),
		artifacts: opaque<ReadonlyArray<TaskArtifact>>(),
		host: Schema.NullOr(opaque<HostView>()),
		access: Access,
		promptingEnabled: Schema.Boolean,
		dbOrganizationId: Schema.UndefinedOr(Schema.String),
		accessNow: Schema.Number,
		sharingNow: Schema.Number,
		optionsNow: Schema.Number,
		draft: Schema.String,
		// Draft writes in flight: the store echoes each one back, and an echo of an older text must not replace newer typing.
		pendingDraftWrites: Schema.Number,
		sharingOpen: Schema.Boolean,
		denying: Schema.NullOr(Denying),
		sending: Schema.Boolean,
		stopPending: Schema.Boolean,
		askPending: Schema.Boolean,
		fork: Schema.NullOr(ForkFrom),
		handoff: Schema.NullOr(opaque<ModelOption>()),
		outgoing: Schema.NullOr(Outgoing),
		files: AttachmentList,
		discoveryEnabled: Schema.Boolean,
		slashRows: opaque<SlashRows | undefined>(),
		settledWorkspacePath: Schema.String,
		commands: opaque<SlashCommands>(),
		panel: opaque<ThreadPanelState>(),
		panelRoute: opaque<ThreadPanelRoute>(),
		preferred: Schema.NullOr(opaque<PanelTab>()),
		navigationSearch: PanelSearch,
		away: Schema.Boolean,
		jumps: Schema.Number,
		// The shared composer's `send` cannot dispatch: it leaves its request here, and a Subscription turns it into a message.
		outbox: opaque<Queue.Queue<ThreadViewMessage>>(),
	}),
	message: ThreadViewMessage,
	restore: false,
	reads: {
		ui: { owner: UiProvider, onChange: (ui) => ThreadViewMessage.ChangedPanelOpen({ panelOpen: ui.panelOpen }) },
		taskDiff: { owner: TaskDiffProvider, optional: true },
		visibility: { owner: TaskDiffVisibilityStoreProvider, optional: true },
	},
})

/**
 * One session's thread, with its task's other sessions in the chapter menu. Everything derives from the id. Draw it under
 * a `UiProvider`, and inside the task's diff scope when `taskManaged` (otherwise it opens the scope itself):
 *   ThreadView(h, { key: sessionId, props: { sessionId, workspaceFocused?, taskManaged?, visible? } })
 * The React fragment of the page, its dialogs and its side panel beside `main`, is children of `main` here (a component's
 * view is one node); a thread that is not task-managed and has a task puts them beside it, in the scope's slot.
 */
export const ThreadView = ThreadViewDef.make({
	init: ({ props }) => {
		const sessionRead = pending(noLiveQueryRead()) as SessionRead
		const eventsRead = pending(noLiveQueryRead()) as EventsRead
		const approvalsRead = pending(noLiveQueryRead()) as ApprovalsRead
		const queuedRead = pending(noLiveQueryRead()) as QueuedRead
		return {
			sessionRead,
			eventsRead,
			approvalsRead,
			queuedRead,
			thread: sessionThreadFrom({
				session: sessionRead,
				events: eventsRead,
				approvals: approvalsRead,
				queued: queuedRead,
			}),
			turns: NO_TURNS,
			taskRead: noLiveQueryRead(),
			artifacts: NO_ARTIFACTS,
			host: null,
			access: { userId: undefined, permissions: taskPermissionsOf(undefined, undefined, undefined, undefined) },
			promptingEnabled: useSettingsStore.getState().orgSettings.multiplayerPromptingEnabled,
			dbOrganizationId: undefined,
			accessNow: Date.now(),
			sharingNow: Date.now(),
			optionsNow: Date.now(),
			draft: draftOf(props.sessionId),
			pendingDraftWrites: 0,
			sharingOpen: false,
			denying: null,
			sending: false,
			stopPending: false,
			askPending: false,
			fork: null,
			handoff: null,
			outgoing: null,
			files: NO_FILES,
			discoveryEnabled: useSettingsStore.getState().agentCommandDiscoveryEnabled,
			slashRows: undefined,
			settledWorkspacePath: '',
			commands: slashCommandsOf({
				rows: undefined,
				discoveryEnabled: useSettingsStore.getState().agentCommandDiscoveryEnabled,
				hostId: null,
				workspacePath: null,
				agent: null,
				continuingSession: true,
			}),
			panel: initialThreadPanel(Date.now(), false),
			panelRoute: { search: {}, again: null },
			preferred: null,
			navigationSearch: {},
			away: false,
			jumps: 0,
			outbox: Effect.runSync(Queue.unbounded<ThreadViewMessage>()),
		}
	},
	update: ($, message) => {
		const { props, model } = $
		const panelOpen = $.reads.ui.panelOpen
		const draftKey = props.sessionId
		const view = derive(model)
		const { session, task } = view
		const upload = (entry: Attachment) =>
			UploadAttachment.make({
				id: entry.id,
				file: entry.file,
				taskId: view.taskId ?? '',
				existing: true,
			}).pipe(Command.map((result) => ThreadViewMessage.FinishedUpload({ result })))
		// `useThreadPanel`'s adjustments and `preferred` again, for a message that changes one of its inputs.
		const refreshedPanel = (patch: {
			readonly panel?: ThreadPanelState
			readonly route?: ThreadPanelRoute
			readonly artifacts?: ReadonlyArray<TaskArtifact>
			readonly task?: Task | null
			readonly events?: ReadonlyArray<EventRow>
			readonly panelOpen?: boolean
		}) => {
			const next = panelOf({
				panel: patch.panel ?? model.panel,
				route: patch.route ?? model.panelRoute,
				artifacts: patch.artifacts ?? model.artifacts,
				task: patch.task === undefined ? task : patch.task,
				// SAFETY: the synced events rows have the columns of `EventRow`, as the React file cast them.
				events: patch.events ?? (model.thread.events as EventRow[]),
				panelOpen: patch.panelOpen ?? panelOpen,
			})
			return { panel: next.panel, preferred: next.preferred }
		}
		const refreshedThread = (patch: {
			readonly sessionRead?: SessionRead
			readonly eventsRead?: EventsRead
			readonly approvalsRead?: ApprovalsRead
			readonly queuedRead?: QueuedRead
		}) =>
			sessionThreadFrom({
				session: patch.sessionRead ?? model.sessionRead,
				events: patch.eventsRead ?? model.eventsRead,
				approvals: patch.approvalsRead ?? model.approvalsRead,
				queued: patch.queuedRead ?? model.queuedRead,
			})
		const refreshedCommands = (patch: {
			readonly rows?: SlashRows | undefined
			readonly discoveryEnabled?: boolean
			readonly session?: Session | null
		}) => {
			const current = patch.session === undefined ? session : patch.session
			return slashCommandsOf({
				rows: (patch.rows === undefined ? model.slashRows : patch.rows)?.data,
				discoveryEnabled: patch.discoveryEnabled ?? model.discoveryEnabled,
				hostId: current?.host_id ?? null,
				workspacePath: current?.working_directory ?? null,
				agent: current?.coding_agent ?? null,
				continuingSession: true,
			})
		}
		// `submit` of the React page: the text goes out as a message, or as a denial's feedback.
		const submit = (
			intent: SendIntent,
			sharedText: string | undefined,
			settle: ((accepted: boolean) => void) | undefined,
		) => {
			const text = withAttachments(sharedText ?? model.draft, task?.slug ?? '', attachmentsMetadata(model.files))
			if (!session || !text || model.sending || attachmentsBlocked(model.files)) {
				return settle ? $.run(RefuseSend.make({ settle })) : $.evolve({})
			}
			// Show the message right away; the round trip takes a few seconds and the composer shouldn't wait on it,
			// or lose focus to a disabled state while it does.
			const clearsDraft = sharedText === undefined
			const sent = $.evolve({
				sending: true,
				draft: clearsDraft ? '' : model.draft,
				pendingDraftWrites: (count) => (clearsDraft ? count + 1 : count),
				outgoing: (current) =>
					!model.denying && intent !== 'queue' ? { text, after: view.userTurns } : current,
			})
			const stored = clearsDraft ? sent.run(StoreDraft.make({ key: draftKey, text: '' })) : sent
			return stored.run(
				SubmitMessage.make({
					sessionId: session.id,
					text,
					intent,
					approvalId: model.denying?.approvalId ?? null,
					before: model.draft,
					restoreDraft: clearsDraft,
					settle,
				}),
			)
		}
		const defaultIntent: SendIntent = view.running ? 'queue' : 'send'
		const toast = (text: string) => $.send(UiProvider, UiStateMessage.ShowedToast({ text }))
		return ThreadViewMessage.match(message, {
			ChangedSession: ({ read }) => {
				const thread = refreshedThread({ sessionRead: read })
				const next = thread.session
				return $.evolve({
					sessionRead: read,
					thread,
					commands: refreshedCommands({ session: next }),
				})
			},
			ChangedEvents: ({ read }) => {
				const thread = refreshedThread({ eventsRead: read })
				// SAFETY: the synced events rows have the columns of `EventRow`, as the React file cast them.
				const events = thread.events as EventRow[]
				return $.evolve({
					eventsRead: read,
					thread,
					turns: buildTurns(events),
					...refreshedPanel({ events }),
				})
			},
			ChangedApprovals: ({ read }) =>
				$.evolve({ approvalsRead: read, thread: refreshedThread({ approvalsRead: read }) }),
			ChangedQueued: ({ read }) => $.evolve({ queuedRead: read, thread: refreshedThread({ queuedRead: read }) }),
			ChangedTask: ({ read }) =>
				$.evolve({ taskRead: read, ...refreshedPanel({ task: pickOf(read.data?.[0]) }) }),
			ChangedArtifacts: ({ artifacts }) => $.evolve({ artifacts, ...refreshedPanel({ artifacts }) }),
			ChangedHost: ({ host }) => $.evolve({ host }),
			ChangedAccess: ({ access }) => $.evolve({ access }),
			ChangedPromptingEnabled: ({ enabled }) => $.evolve({ promptingEnabled: enabled }),
			ChangedDbOrganization: ({ dbOrganizationId }) => $.evolve({ dbOrganizationId }),
			TickedAccessClock: ({ now }) => $.evolve({ accessNow: now }),
			TickedSharingClock: ({ now }) => $.evolve({ sharingNow: now }),
			TickedOptionsClock: ({ now }) => $.evolve({ optionsNow: now }),
			ChangedDraft: ({ text }) => (model.pendingDraftWrites > 0 ? $.evolve({}) : $.evolve({ draft: text })),
			StoredDraft: () => $.evolve({ pendingDraftWrites: (count) => Math.max(0, count - 1) }),
			ChangedDiscoveryEnabled: ({ enabled }) =>
				$.evolve({ discoveryEnabled: enabled, commands: refreshedCommands({ discoveryEnabled: enabled }) }),
			ChangedSlashRows: ({ read }) => $.evolve({ slashRows: read, commands: refreshedCommands({ rows: read }) }),
			SettledWorkspacePath: ({ path }) => {
				const current = session?.working_directory?.trim() ?? ''
				return path === current ? $.evolve({ settledWorkspacePath: path }) : $.evolve({})
			},
			ChangedPanelRoute: ({ route }) => $.evolve({ panelRoute: route, ...refreshedPanel({ route }) }),
			ChangedNavigationSearch: ({ search }) => $.evolve({ navigationSearch: search }),
			ChangedPanelOpen: ({ panelOpen: open }) => $.evolve(refreshedPanel({ panelOpen: open })),
			ChangedAway: ({ away }) => $.evolve({ away }),
			ClickedJumpToLatest: () => $.evolve({ away: false, jumps: (count) => count + 1 }),
			RequestedThread: ({ request }) => {
				if (props.visible === false) {
					return $.evolve({})
				}
				if (request.kind === 'handoff') {
					const target = view.catalog.models.find((option) => option.value === request.model)
					if (view.handoffBlocked) {
						return toast(`Could not hand off. ${view.handoffBlocked}`)
					}
					return target ? $.evolve({ handoff: target }) : $.evolve({})
				}
				if (view.running) {
					return toast('Could not fork while the agent works. Stop it or wait for it to finish.')
				}
				if (view.hostOffline) {
					return toast(`Could not fork. ${model.host?.name ?? 'The host'} is offline.`)
				}
				if (!view.canFork) {
					return toast('Could not fork. This coding agent does not support forks.')
				}
				if (!view.forkTarget || view.forkTarget.kind !== 'user') {
					return toast('Nothing to fork yet. Fork starts from your second message.')
				}
				return $.evolve({ fork: { id: view.forkTarget.id, text: view.forkTarget.text } })
			},
			RequestedMarkRead: () => $.run(MarkRead.make({ sessionId: props.sessionId })),
			UpdatedDraft: ({ value }) =>
				$.evolve({ draft: value, pendingDraftWrites: (count) => count + 1 }).run(
					StoreDraft.make({ key: draftKey, text: value }),
				),
			RequestedSubmit: () => submit(defaultIntent, undefined, undefined),
			RequestedInterruptAndSend: () => submit('interrupt_and_send', undefined, undefined),
			RequestedSendShared: ({ text, interrupt, settle }) =>
				submit(interrupt ? 'interrupt_and_send' : defaultIntent, text, settle),
			SucceededSubmit: ({ denied }) => {
				const settled = $.evolve({
					sending: false,
					denying: denied ? null : model.denying,
					files: NO_FILES,
				})
				const urls = previewsOf(model.files)
				return urls.length > 0 ? settled.run(RevokePreviews.make({ urls })) : settled
			},
			FailedSubmit: ({ before, restoreDraft }) => {
				const failed = $.evolve({
					sending: false,
					outgoing: null,
					draft: (current) => (restoreDraft ? current || before : current),
				})
				const restored = restoreDraft ? failed.run(RestoreDraft.make({ key: draftKey, before })) : failed
				return restored.send(
					UiProvider,
					UiStateMessage.ShowedToast({ text: 'Could not send. Your message is still in the composer.' }),
				)
			},
			RequestedStop: () =>
				model.stopPending || !session
					? $.evolve({})
					: $.evolve({ stopPending: true }).run(StopAgent.make({ sessionId: session.id })),
			SettledStop: ({ ok }) =>
				ok
					? $.evolve({ stopPending: false })
					: $.evolve({ stopPending: false }).send(
							UiProvider,
							UiStateMessage.ShowedToast({
								text: 'Could not stop the agent. Check the session and try again.',
							}),
						),
			RequestedCompact: () =>
				model.askPending || !session
					? $.evolve({})
					: $.evolve({ askPending: true }).run(
							CompactSession.make({ sessionId: session.id, running: view.running }),
						),
			SettledCompact: () => $.evolve({ askPending: false }),
			RequestedChangeSettings: ({ settings }) =>
				session ? $.run(ChangeSettings.make({ sessionId: session.id, settings })) : $.evolve({}),
			RequestedHandoff: ({ model: target }) => $.evolve({ handoff: target }),
			RequestedClearDenial: () => $.evolve({ denying: null }),
			RequestedAddFiles: ({ files }) =>
				view.taskId === null
					? $.evolve({})
					: $.run(
							PrepareAttachments.make({ files: [...files], count: model.files.length }).pipe(
								Command.map((prepared) => ThreadViewMessage.PreparedFiles({ prepared })),
							),
						),
			RequestedRetryAttachment: ({ entry }) =>
				view.taskId !== null && canRetryAttachment(entry)
					? $.evolve({ files: (files) => markAttachmentUploading(files, entry.id) }).run(upload(entry))
					: $.evolve({}),
			RequestedRemoveAttachment: ({ id }) => {
				const removed = model.files.find((file) => file.id === id)
				const step = $.evolve({ files: (files) => removeAttachment(files, id) }).run(
					Command.interrupt(UploadAttachment, { id }),
				)
				return removed ? step.run(RevokePreviews.make({ urls: previewsOf([removed]) })) : step
			},
			PreparedFiles: ({ prepared }) => {
				const added = $.evolve({ files: (files) => [...files, ...prepared.entries] })
				const step = prepared.entries.length > 0 ? added.run(...prepared.entries.map(upload)) : added
				// One toast shows at a time, so only the last text of the batch is ever seen.
				const text = prepared.toasts.at(-1)
				return text === undefined ? step : step.send(UiProvider, UiStateMessage.ShowedToast({ text }))
			},
			FinishedUpload: ({ result }) => {
				const name = model.files.find((file) => file.id === result.id)?.file.name
				const step = $.evolve({ files: (files) => settleAttachment(files, result) })
				return result.status === 'failed' && name !== undefined
					? step.send(UiProvider, UiStateMessage.ShowedToast({ text: attachmentUploadFailedMessage(name) }))
					: step
			},
			RequestedManageSharing: () => $.evolve({ sharingOpen: true }),
			RequestedCloseSharing: () => $.evolve({ sharingOpen: false }),
			RequestedDenyWithFeedback: ({ approvalId, what }) =>
				$.evolve({ denying: { approvalId, what } }).run(FocusComposer.make({})),
			RequestedFork: ({ id, text }) => $.evolve({ fork: { id, text } }),
			RequestedCloseFork: () => $.evolve({ fork: null }),
			RequestedCloseHandoff: () => $.evolve({ handoff: null }),
			RequestedToast: ({ text }) => toast(text),
			RequestedOpenPanel: ({ tab, file }) => {
				if (props.taskManaged === true) {
					return $.run(
						OpenTab.make({
							taskId: view.taskId,
							sessionId: props.sessionId,
							search: model.navigationSearch,
							tab,
							file,
						}),
					)
				}
				return $.evolve(refreshedPanel({ panel: openThreadPanel(model.panel, tab, file) }))
			},
			RequestedTogglePanel: () => {
				const shown = showPanelOf({ panel: model.panel, preferred: model.preferred, task, panelOpen })
				const toggled = toggleThreadPanel(model.panel, { panelOpen, show: shown })
				const step = $.evolve(refreshedPanel({ panel: toggled.state }))
				return toggled.togglePanel ? step.send(UiProvider, UiStateMessage.ToggledPanel()) : step
			},
		})
	},
	subscriptions: ({ props, model }) => {
		const view = derive(model)
		const { session } = view
		const visible = props.visible !== false
		const draftKey = props.sessionId
		const hostId = session?.host_id ?? null
		const userId = model.access.userId
		const granted = session !== undefined && session !== null && isGrantedPrompter(session, userId)
		const accessWindow = session ? sharingWindowKeys(session) : { startedAt: null, expiresAt: null }
		const sharingWindow = session ? promptSharingKeys(session) : { startedAt: null, expiresAt: null }
		const reported =
			model.slashRows?.data?.some((row) => row.workspace_path === model.settledWorkspacePath) ?? false
		return [
			Subscription.make('session', [props.sessionId], ([sessionId]) =>
				threadSessionStream(sessionId).pipe(Stream.map((read) => ThreadViewMessage.ChangedSession({ read }))),
			),
			Subscription.make('events', [props.sessionId], ([sessionId]) =>
				threadEventsStream(sessionId).pipe(Stream.map((read) => ThreadViewMessage.ChangedEvents({ read }))),
			),
			Subscription.make('approvals', [props.sessionId], ([sessionId]) =>
				threadApprovalsStream(sessionId).pipe(
					Stream.map((read) => ThreadViewMessage.ChangedApprovals({ read })),
				),
			),
			Subscription.make('queued', [props.sessionId], ([sessionId]) =>
				threadQueuedStream(sessionId).pipe(Stream.map((read) => ThreadViewMessage.ChangedQueued({ read }))),
			),
			Subscription.make('task', [view.taskId], ([taskId]) =>
				taskRowStream(taskId).pipe(Stream.map((read) => ThreadViewMessage.ChangedTask({ read }))),
			),
			Subscription.make('artifacts', [view.taskId], ([taskId]) =>
				artifactsOfTaskStream(taskId).pipe(
					Stream.map((artifacts) => ThreadViewMessage.ChangedArtifacts({ artifacts })),
				),
			),
			Subscription.make('host', [hostId, session?.created_by ?? null], ([selectedHostId, daemonUserId]) =>
				hostViewStream(selectedHostId, daemonUserId).pipe(
					Stream.map((host) => ThreadViewMessage.ChangedHost({ host })),
				),
			),
			Subscription.make(
				'access',
				[session?.task_id ?? null, session?.resource_owner_user_id ?? null],
				([taskId, ownerId]) =>
					signedInTaskPermissionsStream(
						taskId === null || ownerId === null
							? undefined
							: sessionTaskOf({ task_id: taskId, resource_owner_user_id: ownerId }),
					).pipe(Stream.map((access) => ThreadViewMessage.ChangedAccess({ access }))),
			),
			Subscription.make(
				'prompting-enabled',
				multiplayerPromptingEnabledStream().pipe(
					Stream.map((enabled) => ThreadViewMessage.ChangedPromptingEnabled({ enabled })),
				),
			),
			// Only a teammate on the list loses access with time, so only they wait on the clock.
			granted &&
				Subscription.make(
					'access-clock',
					[accessWindow.startedAt, accessWindow.expiresAt],
					([startedAt, expiresAt]) =>
						sharingClockStream({ startedAt, expiresAt, tick: false }).pipe(
							Stream.map((now) => ThreadViewMessage.TickedAccessClock({ now })),
						),
				),
			// The composer's sharing line ticks for its countdown, and the shared prompt's eligibility follows its window.
			view.canSendPrompt &&
				session &&
				Subscription.make(
					'sharing-clock',
					[sharingWindow.startedAt, sharingWindow.expiresAt],
					([startedAt, expiresAt]) =>
						sharingClockStream({ startedAt, expiresAt, tick: true }).pipe(
							Stream.map((now) => ThreadViewMessage.TickedSharingClock({ now })),
						),
				),
			view.canSendPrompt &&
				session &&
				Subscription.make(
					'options-clock',
					[session.multiplayer_prompting_expires_at?.toString() ?? null],
					([key]) =>
						multiplayerPromptingNowStream(key === null ? null : BigInt(key)).pipe(
							Stream.map((now) => ThreadViewMessage.TickedOptionsClock({ now })),
						),
				),
			view.canSendPrompt &&
				Subscription.make(
					'user-info',
					userInfoStream().pipe(
						Stream.map((info) => info.dbOrganizationId),
						Stream.changes,
						Stream.map((dbOrganizationId) => ThreadViewMessage.ChangedDbOrganization({ dbOrganizationId })),
					),
				),
			Subscription.make('draft', [draftKey], ([key]) =>
				zustandStream(useDraftsStore, (state) => state.drafts[key] ?? null).pipe(
					Stream.map((content) => ThreadViewMessage.ChangedDraft({ text: getTextFromContent(content) })),
				),
			),
			// Reading the session clears its unread dot, including turns that finish while it's open.
			visible &&
				Subscription.make('unread', [props.sessionId], ([sessionId]) =>
					zustandStream(useUnreadStore, (state) => state.unreadSessionIds.has(sessionId)).pipe(
						Stream.filter((unread) => unread),
						Stream.map(() => ThreadViewMessage.RequestedMarkRead()),
					),
				),
			visible &&
				Subscription.make(
					'thread-requests',
					threadRequestStream().pipe(Stream.map((request) => ThreadViewMessage.RequestedThread({ request }))),
				),
			Subscription.make(
				'agent-command-discovery',
				agentCommandDiscoveryEnabledStream().pipe(
					Stream.map((enabled) => ThreadViewMessage.ChangedDiscoveryEnabled({ enabled })),
				),
			),
			Subscription.make(
				'slash-command-rows',
				[hostId, session?.coding_agent ?? null, model.discoveryEnabled],
				([selectedHostId, agent, discoveryEnabled]) =>
					agentSlashCommandRowsStream({ hostId: selectedHostId, agent, discoveryEnabled }).pipe(
						Stream.map((read) => ThreadViewMessage.ChangedSlashRows({ read })),
					),
			),
			// `useDebounce(workspacePath.trim(), 500)`: a change restarts the wait.
			Subscription.make('settle-workspace-path', [session?.working_directory?.trim() ?? ''], ([path]) =>
				Stream.fromEffect(
					settleWorkspacePath(path).pipe(
						Effect.map((settled) => ThreadViewMessage.SettledWorkspacePath({ path: settled })),
					),
				),
			),
			Subscription.make(
				'discover-workspace-agent-commands',
				[
					hostId,
					session?.coding_agent ?? null,
					model.settledWorkspacePath,
					model.discoveryEnabled && (model.slashRows?.isReady ?? false),
					reported,
				],
				([selectedHostId, agent, settledWorkspacePath, enabled, alreadyReported]) =>
					discoverWorkspaceAgentCommandsStream({
						hostId: selectedHostId,
						agent,
						settledWorkspacePath,
						enabled,
						alreadyReported,
					}),
			),
			Subscription.make(
				'panel-route',
				threadPanelRouteStream().pipe(Stream.map((route) => ThreadViewMessage.ChangedPanelRoute({ route }))),
			),
			Subscription.make(
				'navigation-search',
				taskNavigationSearchStream().pipe(
					Stream.map((search) => ThreadViewMessage.ChangedNavigationSearch({ search })),
				),
			),
			Subscription.make('outbox', Stream.fromQueue(model.outbox)),
		]
	},
	view: (h, model) => {
		const { props } = h
		const { workspaceFocused = false, taskManaged = false, visible = true } = props
		const view = derive(model)
		const { session, task, taskId, pendingApprovals, queued, running, settingUp, hostOffline } = view
		const isReady = model.thread.isReady
		if (!session) {
			return h.main
				.class('main')
				.children(
					h.div
						.class('hero')
						.children(
							isReady
								? h.h1.class('status').children("This session doesn't exist")
								: h.div.class('boot-mark'),
						),
				)
		}
		const { host, denying } = model
		const ui = h.reads.ui
		const panelShown = showPanelOf({
			panel: model.panel,
			preferred: model.preferred,
			task,
			panelOpen: ui.panelOpen,
		})
		const turns = model.turns
		// Avatars mark who sent what once teammates can prompt, or already have.
		const multiplayer = isMultiplayerThread(session, [
			...turns.map((turn) => (turn.kind === 'user' ? turn.userId : null)),
			...queued.map((message) => message.user_id),
		])
		const userId = model.access.userId
		const sharing = promptSharingOf(session, model.sharingNow)
		const sharedOptions = sharedResponseOptionsOf({
			session,
			canPrompt: true,
			userId,
			// Only the key is used: the shared composer rebuilds the token getter from the bridged auth.
			getAccessToken: () => Promise.reject(new Error('Read from the bridged auth')),
			dbOrganizationId: model.dbOrganizationId,
			organizationFeatureEnabled: model.promptingEnabled,
			now: model.optionsNow,
		})
		const sharingBlocked = sharingBlockedOf(view.canManageSession, model.promptingEnabled)
		const composerMultiplayer = {
			active: sharing.active,
			detail:
				sharingBlocked ??
				(sharing.active
					? `${plural(sharing.userIds.length, 'teammate')} can prompt${sharing.left ? ` · ${sharing.left} left` : ''}`
					: 'Let teammates prompt this session'),
			disabled: sharingBlocked !== null,
		}
		const composerProps = {
			placeholder: composerPlaceholder({
				denying: denying !== null,
				hostOffline,
				hostName: host?.name,
				running,
				settingUp,
			}),
			running: running && !denying && !settingUp,
			disabled: model.stopPending || model.askPending,
			submitDisabled: hostOffline,
			submitBlocked: hostOffline ? `Start the daemon on ${host?.name ?? 'the host'} to send` : undefined,
			submitLabel: denying ? 'Deny and send' : running ? 'Queue' : 'Send',
			settings: sessionSettings(session),
			catalog: view.catalog,
			handoff: true,
			handoffBlocked: view.handoffBlocked,
			context: contextUsage(session),
			chip: denying ? { label: `Denying ${denying.what}` } : undefined,
			autoFocus: visible && !model.navigationSearch.artifactId,
			commands: model.commands,
			mentionScope: { taskId, hostId: session.host_id, directory: session.working_directory ?? null },
			attachments: task?.slug && !denying ? { files: model.files } : undefined,
			usage: host ? { hostName: host.name, limits: host.host.coding_agent_usage_limits?.claude } : undefined,
			canStop: true,
			canInterruptAndSend: true,
			canCompact: true,
			multiplayer: composerMultiplayer,
		}
		const sharedEmit = {
			RequestedStop: () => ThreadViewMessage.RequestedStop(),
			RequestedCompact: () => ThreadViewMessage.RequestedCompact(),
			RequestedSettings: ({ settings }: { readonly settings: ComposerSettings }) =>
				ThreadViewMessage.RequestedChangeSettings({ settings }),
			RequestedHandoff: ({ model: target }: { readonly model: ModelOption }) =>
				ThreadViewMessage.RequestedHandoff({ model: target }),
			RequestedClearChip: () => ThreadViewMessage.RequestedClearDenial(),
			RequestedAddFiles: ({ files }: { readonly files: ReadonlyArray<File> }) =>
				ThreadViewMessage.RequestedAddFiles({ files }),
			RequestedRetryAttachment: ({ entry }: { readonly entry: Attachment }) =>
				ThreadViewMessage.RequestedRetryAttachment({ entry }),
			RequestedRemoveAttachment: ({ id }: { readonly id: string }) =>
				ThreadViewMessage.RequestedRemoveAttachment({ id }),
			RequestedAddIssue: () => undefined,
			RequestedMultiplayer: () => ThreadViewMessage.RequestedManageSharing(),
			RequestedToast: ({ text }: { readonly text: string }) => ThreadViewMessage.RequestedToast({ text }),
		}
		const composer =
			sharedOptions && !denying
				? SharedComposer(h, {
						key: `${sharedOptions.organizationId}:${sharedOptions.sessionId}:${sharedOptions.memberId}:${sharedOptions.contentAccess}`,
						props: {
							...composerProps,
							options: {
								organizationId: sharedOptions.organizationId,
								sessionId: sharedOptions.sessionId,
								memberId: sharedOptions.memberId,
								contentAccess: sharedOptions.contentAccess,
							},
							send: (text, interrupt) =>
								new Promise<boolean>((resolve) => {
									Queue.offerUnsafe(
										model.outbox,
										ThreadViewMessage.RequestedSendShared({ text, interrupt, settle: resolve }),
									)
								}),
						},
						onEmit: sharedEmit,
					})
				: Composer(h, {
						props: { ...composerProps, value: model.draft },
						onEmit: {
							...sharedEmit,
							RequestedChange: ({ value }) => ThreadViewMessage.UpdatedDraft({ value }),
							RequestedSubmit: () => ThreadViewMessage.RequestedSubmit(),
							RequestedInterruptAndSend: () => ThreadViewMessage.RequestedInterruptAndSend(),
						},
					})
		const title = taskManaged ? sessionName(session) : (task?.name ?? sessionName(session, 'Session'))
		const diff = h.reads.taskDiff
		const visibilityStore = h.reads.visibility
		const dialogs = [
			model.fork
				? ForkDialog(h, {
						key: 'fork',
						props: { session, from: model.fork },
						onEmit: { RequestedClose: () => ThreadViewMessage.RequestedCloseFork() },
					})
				: null,
			model.sharingOpen
				? PromptAccessDialog(h, {
						key: 'sharing',
						props: { session },
						onEmit: {
							RequestedClose: () => ThreadViewMessage.RequestedCloseSharing(),
							RequestedToast: ({ text }) => ThreadViewMessage.RequestedToast({ text }),
						},
					})
				: null,
			model.handoff
				? HandoffDialog(h, {
						key: 'handoff',
						props: { session, model: model.handoff },
						onEmit: { RequestedClose: () => ThreadViewMessage.RequestedCloseHandoff() },
					})
				: null,
		]
		const scoped = taskId !== null && !taskManaged
		const main = h.main
			.key('main')
			.class('main')
			.children(
				h.div
					.key('status')
					.class('sr-only')
					.attr('role', 'status')
					.children(statusAnnouncement(session.status)),
				h.div
					.key('titlebar')
					.class('titlebar')
					.children(
						h.span.class('title').children(title),
						!taskManaged ? ChapterMenu(h, { key: 'chapters', props: { session } }) : null,
						ThreadActions(h, { key: 'actions', props: { session } }),
						h.span.class('sp'),
						SharingPill(h, {
							key: 'sharing-pill',
							props: { session },
							onEmit: { RequestedToast: ({ text }) => ThreadViewMessage.RequestedToast({ text }) },
						}),
						task && diff && visibilityStore
							? DiffStat(h, {
									key: 'diff-stat',
									props: { task, resource: diff, visibilityStore },
									onEmit: {
										RequestedOpen: () => ThreadViewMessage.RequestedOpenPanel({ tab: 'review' }),
									},
								})
							: null,
						EnvironmentMenu(h, {
							key: 'environment',
							props: { session, host },
							onEmit: { RequestedToast: ({ text }) => ThreadViewMessage.RequestedToast({ text }) },
						}),
						task && !taskManaged
							? h.button
									.key('panel-toggle')
									.attrs({
										type: 'button',
										title: `${panelShown ? 'Close side panel' : 'Review, artifacts and PR'} (${shortcutHint('panel')})`,
										'aria-label': 'Toggle side panel',
										'aria-pressed': String(panelShown),
									})
									.class('iconbtn panel-toggle')
									.on('click', ThreadViewMessage.RequestedTogglePanel())
									.children(Icon(h, 'PanelRight', PanelRight, { class: 'i', strokeWidth: 1.6 }))
							: null,
					),
				h.div
					.key('scroll')
					.class('scroll')
					.onMount(
						StickToBottom({
							contentKey: `${model.thread.events.length}:${pendingApprovals.length}:${queued.length}:${view.showOutgoing}`,
							jumps: model.jumps,
						}).pipe(Mount.map((away) => ThreadViewMessage.ChangedAway({ away }))),
					)
					.children(
						h.div
							.key('col')
							.class('col')
							.onMount(ReleasePreviewsOnLeave({ urls: previewsOf(model.files) }))
							.children(
								!isReady ? h.div.key('boot').class('boot-mark') : null,
								Transcript(h, {
									turns,
									running: running && !settingUp,
									reviewable: task !== null && canReview(task),
									taskId,
									multiplayer,
									onFork: view.canFork
										? (turn) => ThreadViewMessage.RequestedFork({ id: turn.id, text: turn.text })
										: undefined,
									onOpen: task
										? (tab, file) => ThreadViewMessage.RequestedOpenPanel({ tab, file })
										: undefined,
								}),
								view.showOutgoing && model.outgoing
									? h.div
											.key('outgoing')
											.class('turn-user outgoing')
											.children(
												multiplayer && userId
													? WiredUserAvatar(h, {
															key: 'outgoing-avatar',
															props: { userId, size: 24 },
														})
													: null,
												h.div.class('bubble').children(model.outgoing.text),
											)
									: null,
								(settingUp || workspaceFocused) && taskId
									? h.div
											.key('workspace')
											.onMount(ScrollWorkspaceIntoView({ focused: workspaceFocused }))
											.children(
												WorkspaceSetup(h, {
													props: { taskId, waitingForWorkspace: settingUp },
												}),
											)
									: null,
								isReady &&
									task &&
									view.canSendPrompt &&
									!running &&
									pendingApprovals.length === 0 &&
									session.status !== 'failed' &&
									session.status !== 'lost'
									? NextStepCard(h, {
											key: 'next-step',
											props: { session, task, host },
											onEmit: {
												RequestedToast: ({ text }) =>
													ThreadViewMessage.RequestedToast({ text }),
											},
										})
									: null,
							),
					),
				h.div
					.key('dock')
					.class('col dock')
					.children(
						model.away
							? h.button
									.key('to-latest')
									.attrs({ type: 'button', title: 'Jump to latest', 'aria-label': 'Jump to latest' })
									.class('to-latest')
									.on('click', ThreadViewMessage.ClickedJumpToLatest())
									.children(Icon(h, 'ArrowDown', ArrowDown, { class: 'i sm', strokeWidth: 1.8 }))
							: null,
						SessionNotice(h, {
							key: 'notice',
							props: { session, host, taskId },
							onEmit: { RequestedToast: ({ text }) => ThreadViewMessage.RequestedToast({ text }) },
						}),
						pendingApprovals[0] && view.canResolveApproval && !denying
							? AskCard(h, {
									key: pendingApprovals[0].id,
									props: {
										// SAFETY: a synced approvals row has the fields `PendingApproval` reads.
										approval: pendingApprovals[0] as PendingApproval,
										total: pendingApprovals.length,
									},
									onEmit: {
										RequestedDenyWithFeedback: ({ approvalId, what }) =>
											ThreadViewMessage.RequestedDenyWithFeedback({ approvalId, what }),
										RequestedToast: ({ text }) => ThreadViewMessage.RequestedToast({ text }),
									},
								})
							: null,
						queued.length > 0
							? QueueHeader(h, {
									key: 'queue-header',
									props: { count: queued.length, ownerId: session.resource_owner_user_id },
									onEmit: {
										RequestedToast: ({ text }) => ThreadViewMessage.RequestedToast({ text }),
									},
								})
							: null,
						queued.map((message) =>
							QueuedMessage(h, {
								key: message.id,
								props: {
									multiplayer,
									sessionId: session.id,
									message: { id: message.id, content: message.content, user_id: message.user_id },
									disabled: hostOffline || !view.canSendPrompt,
								},
								onEmit: { RequestedToast: ({ text }) => ThreadViewMessage.RequestedToast({ text }) },
							}),
						),
						view.canSendPrompt
							? composer
							: ReadOnlyNotice(h, {
									key: 'read-only',
									props: { session, waiting: pendingApprovals.length > 0 },
								}),
					),
				scoped ? null : dialogs,
			)
		const panelNodes =
			task && !taskManaged && panelShown
				? [
						h.button
							.key('panel-scrim')
							.attrs({ type: 'button', 'aria-label': 'Close panel' })
							.class('panel-scrim')
							.on('click', ThreadViewMessage.RequestedTogglePanel()),
						SidePanel(h, {
							key: 'side-panel',
							props: {
								task,
								preferred: model.preferred,
								requested: model.panel.request,
								sessionId: session.id,
								artifacts: model.artifacts,
							},
							onEmit: { RequestedClose: () => ThreadViewMessage.RequestedTogglePanel() },
						}),
					]
				: []
		if (!scoped || taskId === null) {
			return main
		}
		// One diff stream per task, shared by the title bar's stat and the Review tab.
		const page = [main, ...dialogs, ...panelNodes]
		return TaskDiffScope(h, {
			key: taskId,
			props: { taskId },
			slots: {
				children: page,
				loading: h.main.class('main').children(h.div.class('hero').children(h.div.class('boot-mark'))),
				missing: page,
			},
		})
	},
})
