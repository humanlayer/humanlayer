import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'

import { SessionTable } from '@/components/session-table/SessionTable.ui'
import type { TableSession } from '@/components/session-table/types'
import { isTaskSharedWithOrgStream } from '@/hooks/live-queries/useIsTaskSharedWithOrg.ui'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'

export const TaskSessionsAreaProps = Schema.Struct({
	taskId: Schema.String,
	// `task.resource_owner_user_id`.
	taskOwnerUserId: Schema.String,
	// `data.sessions`, `data.isOwner`, `data.canEditTask` and `data.canCreateSession`.
	sessions: opaque<TableSession[]>(),
	isOwner: Schema.Boolean,
	canEditTask: Schema.Boolean,
	canCreateSession: Schema.Boolean,
	// `artifactPanel.isSidebarCollapsed`.
	isSidebarCollapsed: Schema.Boolean,
	// `sessionsTable.editingSessionId`: the row being edited, which the page state owns.
	editingSessionId: Schema.NullOr(Schema.String),
	// `sessionsTable.shouldIgnoreMouseEvent`: reads the page state's focus source when a row is entered or left.
	shouldIgnoreMouseEvent: opaque<() => boolean>(),
})

// `sessionsTable.setEditingSessionId`, `handleActivateSession`, `handleActivateDraft`, `handleCreateSession`,
// `handleSaveSessionTitle`, `handleArchiveSession` and `handleOpenBypassSessionDialog`. Only the owner of the edit
// controls (`canEditTask`) ever sends the editing, save, archive and bypass requests, as the React table only got those
// handlers then.
export const TaskSessionsAreaEvents = UiSchema.TaggedEnum({
	RequestedCreateSession: {},
	RequestedChangeEditing: { sessionId: Schema.NullOr(Schema.String) },
	RequestedActivateSession: { session: opaque<TableSession>() },
	RequestedActivateDraft: { session: opaque<TableSession>() },
	RequestedSaveTitle: { sessionId: Schema.String, title: Schema.String },
	RequestedOpenArchiveDialog: { session: opaque<TableSession>() },
	RequestedOpenBypassDialog: { session: opaque<TableSession>() },
})

const TaskSessionsAreaMessage = UiSchema.TaggedEnum({
	ChangedOrgMembers: { members: opaque<OrgMembersState>() },
	ChangedSharedWithOrg: { isSharedWithOrg: Schema.Boolean },
	ClickedCreateSession: {},
	RequestedChangeEditingTable: { sessionId: Schema.NullOr(Schema.String) },
	RequestedSaveTitleTable: { sessionId: Schema.String, title: Schema.String },
	ClickedTableRow: { sessionId: Schema.String },
	EnteredTableRow: { sessionId: Schema.String },
	LeftTableRow: {},
	RequestedOpenArchiveDialogTable: { sessionId: Schema.String },
	RequestedOpenBypassDialogTable: { sessionId: Schema.String },
})

// Hover only moves the focus once the pointer itself moved: a row scrolling under a still pointer must not steal it.
const FocusSessionUnderPointer = Command.make(
	'app/task-detail/FocusSessionUnderPointer',
	{ args: { sessionId: Schema.String, shouldIgnoreMouseEvent: opaque<() => boolean>() } },
	({ sessionId, shouldIgnoreMouseEvent }) =>
		Effect.sync(() => {
			if (shouldIgnoreMouseEvent()) {
				return
			}
			useFocusStore.getState().setFocusedSessionId(sessionId, 'mouse')
		}).pipe(Effect.as(Component.noop)),
)

const ClearSessionFocus = Command.make(
	'app/task-detail/ClearSessionFocus',
	{ args: { shouldIgnoreMouseEvent: opaque<() => boolean>() } },
	({ shouldIgnoreMouseEvent }) =>
		Effect.sync(() => {
			if (shouldIgnoreMouseEvent()) {
				return
			}
			useFocusStore.getState().setFocusedSessionId(null, 'mouse')
		}).pipe(Effect.as(Component.noop)),
)

const sessionOf = (sessions: ReadonlyArray<TableSession>, sessionId: string) =>
	sessions.find((session) => session.id === sessionId)

/**
 * The sessions area of the task detail page: an empty state with a create
 * button when the task has no sessions, otherwise the session table wired to
 * the focus/edit/archive handlers.
 *
 * Draw it as `TaskSessionsArea(h, { props: { taskId, taskOwnerUserId, sessions, isOwner, canEditTask, canCreateSession, isSidebarCollapsed, editingSessionId, shouldIgnoreMouseEvent }, onEmit: { RequestedCreateSession, RequestedChangeEditing, RequestedActivateSession, RequestedActivateDraft, RequestedSaveTitle, RequestedOpenArchiveDialog, RequestedOpenBypassDialog } })`.
 */
export const TaskSessionsArea = Html.component({
	name: 'TaskSessionsArea',
	props: TaskSessionsAreaProps,
	model: Schema.Struct({
		orgMembers: opaque<OrgMembersState>(),
		isSharedWithOrg: Schema.Boolean,
	}),
	message: TaskSessionsAreaMessage,
	events: TaskSessionsAreaEvents,
}).make({
	init: () => ({ orgMembers: { membersMap: new Map(), isLoading: true }, isSharedWithOrg: false }),
	update: {
		ChangedOrgMembers: ($, { members }) => $.evolve({ orgMembers: members }),
		ChangedSharedWithOrg: ($, { isSharedWithOrg }) => $.evolve({ isSharedWithOrg }),
		ClickedCreateSession: ($) => $.emit(TaskSessionsAreaEvents.RequestedCreateSession()),
		RequestedChangeEditingTable: ($, { sessionId }) =>
			$.props.canEditTask ? $.emit(TaskSessionsAreaEvents.RequestedChangeEditing({ sessionId })) : $.model,
		RequestedSaveTitleTable: ($, { sessionId, title }) =>
			$.props.canEditTask ? $.emit(TaskSessionsAreaEvents.RequestedSaveTitle({ sessionId, title })) : $.model,
		ClickedTableRow: ($, { sessionId }) => {
			const session = sessionOf($.props.sessions, sessionId)
			if (!session) {
				return $.model
			}
			return $.emit(
				session.status === 'draft'
					? TaskSessionsAreaEvents.RequestedActivateDraft({ session })
					: TaskSessionsAreaEvents.RequestedActivateSession({ session }),
			)
		},
		EnteredTableRow: ($, { sessionId }) => {
			const session = sessionOf($.props.sessions, sessionId)
			if (!session) {
				return $.model
			}
			return $.run(
				FocusSessionUnderPointer.make({ sessionId, shouldIgnoreMouseEvent: $.props.shouldIgnoreMouseEvent }),
			)
		},
		LeftTableRow: ($) => $.run(ClearSessionFocus.make({ shouldIgnoreMouseEvent: $.props.shouldIgnoreMouseEvent })),
		RequestedOpenArchiveDialogTable: ($, { sessionId }) => {
			const session = sessionOf($.props.sessions, sessionId)
			return $.props.canEditTask && session
				? $.emit(TaskSessionsAreaEvents.RequestedOpenArchiveDialog({ session }))
				: $.model
		},
		RequestedOpenBypassDialogTable: ($, { sessionId }) => {
			const session = sessionOf($.props.sessions, sessionId)
			return $.props.canEditTask && session
				? $.emit(TaskSessionsAreaEvents.RequestedOpenBypassDialog({ session }))
				: $.model
		},
	},
	subscriptions: ({ props }) => [
		Subscription.make(
			'org-members',
			orgMembersStream().pipe(Stream.map((members) => TaskSessionsAreaMessage.ChangedOrgMembers({ members }))),
		),
		Subscription.make('task-shared-with-org', [props.taskId], ([taskId]) =>
			isTaskSharedWithOrgStream(taskId).pipe(
				Stream.map((read) =>
					TaskSessionsAreaMessage.ChangedSharedWithOrg({ isSharedWithOrg: (read.data?.length ?? 0) > 0 }),
				),
			),
		),
	],
	view: (h, model) => {
		const { sessions, isOwner, canEditTask, canCreateSession, isSidebarCollapsed, editingSessionId } = h.props
		return h.div.class('flex-1 min-h-0 overflow-hidden flex flex-col').children(
			sessions.length === 0
				? h.div
						.class('flex flex-col items-center justify-center py-12 text-muted-foreground')
						.children(
							h.p.class('mb-4').children('No sessions in this task yet'),
							canCreateSession &&
								Button(h, { size: 'lg' })
									.on('click', TaskSessionsAreaMessage.ClickedCreateSession())
									.children(
										'Create Session',
										h.kbd
											.class('ml-2 px-1.5 py-0.5 text-xs font-mono border rounded bg-muted')
											.children('C'),
									),
						)
				: h.div.class('h-full overflow-hidden').children(
						SessionTable(h, {
							props: {
								sessions,
								isArchivedView: false,
								isDraftsView: false,
								hideTaskColumn: true,
								compactMode: !isSidebarCollapsed,
								showCreatedBy:
									!isOwner ||
									sessions.some((session) => session.createdByUserId !== h.props.taskOwnerUserId),
								orgMembers: model.orgMembers.membersMap,
								editingSessionId: canEditTask ? editingSessionId : null,
								controlsEditing: canEditTask,
								isShareLinkHidden: !model.isSharedWithOrg,
								isArchiveActionHidden: !canEditTask,
								isBypassActionHidden: !canEditTask,
								stickyHeader: true,
							},
							onEmit: {
								RequestedChangeEditing: ({ sessionId }) =>
									TaskSessionsAreaMessage.RequestedChangeEditingTable({ sessionId }),
								RequestedSaveTitle: ({ sessionId, title }) =>
									TaskSessionsAreaMessage.RequestedSaveTitleTable({ sessionId, title }),
								ClickedRow: ({ sessionId }) => TaskSessionsAreaMessage.ClickedTableRow({ sessionId }),
								EnteredRow: ({ sessionId }) => TaskSessionsAreaMessage.EnteredTableRow({ sessionId }),
								LeftRow: () => TaskSessionsAreaMessage.LeftTableRow(),
								RequestedOpenArchiveDialog: ({ sessionId }) =>
									TaskSessionsAreaMessage.RequestedOpenArchiveDialogTable({ sessionId }),
								RequestedOpenBypassDialog: ({ sessionId }) =>
									TaskSessionsAreaMessage.RequestedOpenBypassDialogTable({ sessionId }),
								// The React area passed no empty-state callbacks, and the table is drawn only with sessions.
								RequestedCreateSession: () => undefined,
								RequestedOpenCommandPalette: () => undefined,
								RequestedNavigateToSessions: () => undefined,
							},
						}),
					),
		)
	},
})
