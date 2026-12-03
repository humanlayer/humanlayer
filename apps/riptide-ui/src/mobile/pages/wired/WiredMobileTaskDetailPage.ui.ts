import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import type { ArtifactViewMode } from '@humanlayer/ui/components/artifact-viewer.ui'
import type { SessionLabel } from '@humanlayer/ui/components/session-label-badge.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { eq, and } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'

import type { SessionStatus } from '@/components/session-table/types'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { artifactContentStream } from '@/hooks/live-queries/useArtifactContent.ui'
import {
	noTaskWorkspaceSetupSource,
	type TaskWorkspaceSetupSource,
	taskWorkspaceSetupSourceStream,
	taskWorkspaceSetupViewOf,
} from '@/hooks/live-queries/useTaskWorkspaceSetup.ui'
import { userInfoStream } from '@/hooks/useUserInfo.ui'
import type { UserInfoState } from '@/hooks/useUserInfo.ui'
import { compareSessionsByActivityMinute } from '@/lib/activitySorting'
import type { MobileArtifactItem } from '@/mobile/components/pure/MobileArtifactSheet.ui'
import type { MobileBreadcrumbDetail } from '@/mobile/components/pure/MobileBreadcrumb.ui'
import type { MobileWorkspaceSetupSummaryProps } from '@/mobile/components/pure/MobileWorkspaceSetupSummary.ui'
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
import { WiredMobileTaskOwnerControl } from '@/mobile/components/wired/WiredMobileTaskOwnerControl.ui'
import {
	mobileCommentSeenStream,
	mobileTaskCommentRowsStream,
	mobileTaskCommentsOf,
} from '@/mobile/hooks/useMobileTaskComments.ui'
import type { MobileTaskDetailSession } from '@/mobile/pages/pure/MobileTaskDetailPage.ui'
import { MobileTaskDetailPage } from '@/mobile/pages/pure/MobileTaskDetailPage.ui'
import { formatTimestamp } from '@/utils/formatting'
import { timestampToISOString } from '@/utils/session-transforms'

const taskRowsStream = (taskId: string) =>
	syncLiveQueryStream((q, { tasksCollection }) =>
		q.from({ tasks: tasksCollection }).where(({ tasks }) => eq(tasks.id, taskId)),
	)

const sessionRowsStream = (taskId: string) =>
	syncLiveQueryStream((q, { sessionsCollection }) =>
		q.from({ sessions: sessionsCollection }).where(({ sessions }) => eq(sessions.task_id, taskId)),
	)

// Non-deleted artifacts of the task, newest first.
const artifactRowsStream = (taskId: string) =>
	syncLiveQueryStream((q, { artifactsMetadataCollection }) =>
		q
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
			.orderBy(({ artifacts }) => artifacts.last_updated_at, 'desc'),
	)

type TaskRow = NonNullable<Stream.Success<ReturnType<typeof taskRowsStream>>['data']>[number]
type SessionRow = NonNullable<Stream.Success<ReturnType<typeof sessionRowsStream>>['data']>[number]
type ArtifactRow = NonNullable<Stream.Success<ReturnType<typeof artifactRowsStream>>['data']>[number]

const Message = UiSchema.TaggedEnum({
	ChangedTask: { task: opaque<TaskRow | undefined>() },
	ChangedSessions: { sessions: opaque<ReadonlyArray<SessionRow> | undefined>(), isReady: Schema.Boolean },
	ChangedArtifacts: { artifacts: opaque<ReadonlyArray<ArtifactRow> | undefined>() },
	ChangedWorkspaceSetup: { source: opaque<TaskWorkspaceSetupSource>() },
	ChangedComments: { comments: opaque<ReadonlyArray<ArtifactComment>>() },
	ChangedCommentSeen: { lastSeenByThread: opaque<Record<string, number>>() },
	ChangedUser: { user: opaque<UserInfoState>() },
	ChangedArtifactContent: { content: opaque<string | undefined>() },
	ClickedBack: {},
	ClickedSession: { sessionId: Schema.String },
	ClickedNewSession: {},
	ClickedOpenArtifacts: {},
	RequestedOpenArtifactSheet: {},
	RequestedCloseArtifactSheet: {},
	PickedArtifact: { artifactId: Schema.String },
	RequestedCloseArtifact: {},
	PickedViewMode: { mode: opaque<ArtifactViewMode>() },
})

const NavigateToSessions = Command.make('app/mobile/NavigateToSessions', { args: {} }, () =>
	navigate({ to: '/sessions' }).pipe(Effect.as(Component.noop)),
)

const NavigateToSession = Command.make(
	'app/mobile/NavigateToSession',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) => navigate({ to: '/sessions/$sessionId', params: { sessionId } }).pipe(Effect.as(Component.noop)),
)

const NavigateToDraftSession = Command.make(
	'app/mobile/NavigateToDraftSession',
	{ args: { taskId: Schema.String } },
	({ taskId }) => navigate({ to: '/sessions/draft', search: { taskId } }).pipe(Effect.as(Component.noop)),
)

const NO_USER: UserInfoState = {
	dbOrganizationId: undefined,
	userId: undefined,
	commitTrackingEnabled: false,
	prTrackingEnabled: false,
	isLoading: true,
}

// Sort sessions: active before archived, then most recent activity minute first.
const sessionItemsOf = (
	sessionData: ReadonlyArray<SessionRow> | undefined,
	sessionsReady: boolean,
): MobileTaskDetailSession[] => {
	if (!sessionsReady || !sessionData) {
		return []
	}
	return [...sessionData]
		.sort((a, b) => {
			const archivedA = a.archived ? 1 : 0
			const archivedB = b.archived ? 1 : 0
			if (archivedA !== archivedB) {
				return archivedA - archivedB
			}
			return compareSessionsByActivityMinute(a, b)
		})
		.map((s): MobileTaskDetailSession => {
			const createdAtIso = timestampToISOString(s.created_at)
			// SAFETY: the labels column holds session labels.
			const sessionLabels = s.labels as SessionLabel[] | null
			const label = Array.isArray(sessionLabels) && sessionLabels.length > 0 ? sessionLabels[0] : undefined

			return {
				sessionId: s.id,
				title: s.title ?? s.summary ?? s.prompt ?? 'Untitled Session',
				// SAFETY: the status column holds a session status.
				status: s.status as SessionStatus | undefined,
				label,
				createdAt: createdAtIso ? formatTimestamp(createdAtIso) : undefined,
				archived: s.archived ?? false,
			}
		})
}

const headerDetailsOf = (
	task: TaskRow | undefined,
	sessionData: ReadonlyArray<SessionRow> | undefined,
	sessionsReady: boolean,
): MobileBreadcrumbDetail[] => {
	const details: MobileBreadcrumbDetail[] = []
	if (task?.default_working_directory) {
		details.push({ label: 'Directory', value: task.default_working_directory, mono: true })
	}
	if (task?.ticket_id || task?.ticket_url) {
		details.push({ label: 'Ticket', value: task.ticket_id ?? task.ticket_url ?? '' })
	}
	const createdAtIso = timestampToISOString(task?.created_at)
	if (createdAtIso) {
		details.push({ label: 'Created', value: formatTimestamp(createdAtIso) })
	}
	if (sessionsReady && sessionData) {
		const activeCount = sessionData.filter((s) => !s.archived).length
		const archivedCount = sessionData.length - activeCount
		const base = `${activeCount} ${activeCount === 1 ? 'session' : 'sessions'}`
		details.push({
			label: 'Sessions',
			value: archivedCount > 0 ? `${base} · ${archivedCount} archived` : base,
		})
	}
	return details
}

// Wired mobile task detail page.
// Fetches task name and sessions from TanStack DB and wires all navigation and actions.
// Draw it as `WiredMobileTaskDetailPage(h, { props: { taskId } })`.
export const WiredMobileTaskDetailPage = Html.component({
	name: 'WiredMobileTaskDetailPage',
	props: Schema.Struct({ taskId: Schema.String }),
	model: Schema.Struct({
		task: opaque<TaskRow | undefined>(),
		sessions: opaque<ReadonlyArray<SessionRow> | undefined>(),
		sessionsReady: Schema.Boolean,
		dbArtifacts: opaque<ReadonlyArray<ArtifactRow> | undefined>(),
		workspaceSource: opaque<TaskWorkspaceSetupSource>(),
		comments: opaque<ReadonlyArray<ArtifactComment>>(),
		lastSeenByThread: opaque<Record<string, number>>(),
		user: opaque<UserInfoState>(),
		artifactsController: opaque<ArtifactsControllerState>(),
		artifactContent: opaque<string | undefined>(),
	}),
	message: Message,
}).make({
	init: () => ({
		task: undefined,
		sessions: undefined,
		sessionsReady: false,
		dbArtifacts: undefined,
		workspaceSource: noTaskWorkspaceSetupSource,
		comments: [],
		lastSeenByThread: {},
		user: NO_USER,
		artifactsController: initialArtifactsControllerState,
		artifactContent: undefined,
	}),
	update: {
		ChangedTask: ($, { task }) => $.evolve({ task }),
		ChangedSessions: ($, { sessions, isReady }) => $.evolve({ sessions, sessionsReady: isReady }),
		ChangedArtifacts: ($, { artifacts }) => $.evolve({ dbArtifacts: artifacts }),
		ChangedWorkspaceSetup: ($, { source }) => $.evolve({ workspaceSource: source }),
		ChangedComments: ($, { comments }) => $.evolve({ comments }),
		ChangedCommentSeen: ($, { lastSeenByThread }) => $.evolve({ lastSeenByThread }),
		ChangedUser: ($, { user }) => $.evolve({ user }),
		ChangedArtifactContent: ($, { content }) => $.evolve({ artifactContent: content }),
		ClickedBack: ($) => $.run(NavigateToSessions.make({})),
		ClickedSession: ($, { sessionId }) => $.run(NavigateToSession.make({ sessionId })),
		ClickedNewSession: ($) => $.run(NavigateToDraftSession.make({ taskId: $.props.taskId })),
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
	subscriptions: ($) => [
		Subscription.make('task', [$.props.taskId], ([taskId]) =>
			taskRowsStream(taskId).pipe(Stream.map((read) => Message.ChangedTask({ task: read.data?.[0] }))),
		),
		Subscription.make('sessions', [$.props.taskId], ([taskId]) =>
			sessionRowsStream(taskId).pipe(
				Stream.map((read) => Message.ChangedSessions({ sessions: read.data, isReady: read.isReady })),
			),
		),
		Subscription.make('artifacts', [$.props.taskId], ([taskId]) =>
			artifactRowsStream(taskId).pipe(Stream.map((read) => Message.ChangedArtifacts({ artifacts: read.data }))),
		),
		Subscription.make('workspace-setup', [$.props.taskId], ([taskId]) =>
			taskWorkspaceSetupSourceStream(taskId).pipe(
				Stream.map((source) => Message.ChangedWorkspaceSetup({ source })),
			),
		),
		Subscription.make('task-comments', [$.props.taskId], ([taskId]) =>
			mobileTaskCommentRowsStream(taskId).pipe(Stream.map((comments) => Message.ChangedComments({ comments }))),
		),
		Subscription.make(
			'comment-seen',
			mobileCommentSeenStream().pipe(
				Stream.map((lastSeenByThread) => Message.ChangedCommentSeen({ lastSeenByThread })),
			),
		),
		Subscription.make('user-info', userInfoStream().pipe(Stream.map((user) => Message.ChangedUser({ user })))),
		Subscription.make('artifact-content', [$.model.artifactsController.selectedArtifactId], ([artifactId]) =>
			artifactContentStream(artifactId).pipe(
				Stream.map(({ artifact }) =>
					Message.ChangedArtifactContent({ content: artifact?.content ?? undefined }),
				),
			),
		),
	],
	view: (h, model) => {
		const { taskId } = h.props
		const { task, sessions: sessionData, sessionsReady, dbArtifacts } = model

		// Unread comment awareness for the artifact list (no send from this page: there's no session context, so only
		// the unread markers are used).
		const { unreadArtifactIds, unreadCount } = mobileTaskCommentsOf({
			comments: model.comments,
			lastSeenByThread: model.lastSeenByThread,
			userId: model.user.userId,
		})

		const artifacts: MobileArtifactItem[] = dbArtifacts?.length
			? dbArtifacts.map((artifact) => ({
					artifactId: artifact.id,
					filename: artifact.file_name,
					category: 'unreferenced',
					hasUnreadComments: unreadArtifactIds.has(artifact.id),
				}))
			: []

		const workspaceSetup = taskWorkspaceSetupViewOf(
			model.workspaceSource,
			null,
			task?.workspace_spec?.setupBlocksFirstSession ?? false,
		)
		const mobileWorkspaceSetup = ((): MobileWorkspaceSetupSummaryProps | undefined => {
			const row = workspaceSetup.activeRow
			if (!row) {
				return undefined
			}
			if (row.error) {
				return {
					state: 'failed',
					stage: row.error.stage,
					message: row.error.message,
					hostName: workspaceSetup.activeHostName,
				}
			}
			if (row.status === 'done') {
				return { state: 'ready', stage: 'done', hostName: workspaceSetup.activeHostName }
			}
			if (workspaceSetup.isBlockingFirstSession) {
				return { state: 'waiting', stage: row.status, hostName: workspaceSetup.activeHostName }
			}
			return {
				state: row.status === 'setup_requested' ? 'queued' : 'running',
				stage: row.status,
				hostName: workspaceSetup.activeHostName,
			}
		})()

		const { trigger, sheet } = WiredMobileArtifactsController(h, {
			artifacts,
			unreadCount,
			state: model.artifactsController,
			selectedArtifactContent: model.artifactContent,
			messages: {
				ClickedOpenArtifacts: Message.ClickedOpenArtifacts(),
				RequestedOpenArtifactSheet: Message.RequestedOpenArtifactSheet(),
				RequestedCloseArtifactSheet: Message.RequestedCloseArtifactSheet(),
				PickedArtifact: (artifactId) => Message.PickedArtifact({ artifactId }),
				RequestedCloseArtifact: Message.RequestedCloseArtifact(),
				PickedViewMode: (mode) => Message.PickedViewMode({ mode }),
			},
		})

		return MobileTaskDetailPage(h, {
			taskId,
			taskName: task?.name ?? '',
			headerDetails: headerDetailsOf(task, sessionData, sessionsReady),
			sessions: sessionItemsOf(sessionData, sessionsReady),
			workspaceSetup: mobileWorkspaceSetup,
			children: task
				? [
						WiredMobileTaskOwnerControl(h, {
							props: {
								taskId,
								taskName: task.name,
								resourceOwnerUserId: task.resource_owner_user_id,
							},
						}),
					]
				: [],
			onBack: Message.ClickedBack(),
			onSessionClick: (sessionId) => Message.ClickedSession({ sessionId }),
			onNewSession: Message.ClickedNewSession(),
			artifactTrigger: trigger ? [trigger] : undefined,
			artifactSheet: [sheet],
		})
	},
})
