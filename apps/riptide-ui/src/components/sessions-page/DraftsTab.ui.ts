import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { BypassPermissionsDialog } from '@humanlayer/ui/components/bypass-permissions-dialog.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { FileText, Inbox } from 'lucide'

import { SessionTable } from '@/components/session-table/SessionTable.ui'
import type { TableSession } from '@/components/session-table/types'
import type { TableTask } from '@/components/task-table/TaskTable'
import { TaskTable, type TaskTablePaletteIcons } from '@/components/task-table/TaskTable.ui'
import { AuthBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { readApi } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import {
	archiveAdoptionHotkeyStream,
	archiveBindingStream,
	archiveFallbackEnabled,
	archiveHotkeyStream,
	readArchiveBinding,
} from '@/hooks/hotkeys/useArchiveHotkey.ui'
import { draftSessionsStream } from '@/hooks/live-queries/useDraftSessions.ui'
import type { TaskDraft } from '@/hooks/live-queries/useDraftTasks'
import { draftTasksStream } from '@/hooks/live-queries/useDraftTasks.ui'
import { useFocusStore } from '@/hooks/stores/focusStore'
import type { ArchiveKeybinding } from '@/hooks/stores/settingsStore'
import { editingSessionIdStream, readEditingSessionId, requestBypassPermissions } from '@/hooks/useSessionRowActions.ui'
import {
	hasFocusedSessionStream,
	hasCopyableSessions,
	readHasFocusedSession,
	SessionTableHotkeyAction,
	sessionTableHotkeyStream,
} from '@/hooks/useSessionTableHotkeys.ui'
import { buildTaskActions } from '@/hooks/useTaskActions'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'
import { toTableSession } from '@/utils/session-transforms'
import { showUndoToast } from '@/utils/undoToast'

import {
	ArchiveOrDiscardSession,
	ConfirmBypass,
	CopySessionUrl,
	EditSessionTitle,
	ExplainArchiveBinding,
	FocusSessionUnderPointer,
	noUser,
	OpenSession,
	OpenSessionDraft,
	SaveSessionTitle,
	ToggleAutoAccept,
	userIdNow,
} from './ActiveSessionsTab.ui'

export const DraftsTabProps = Schema.Struct({
	// The palette's icons are React components until the palette is ported: the React adapter passes them in.
	paletteIcons: Schema.optional(opaque<TaskTablePaletteIcons>()),
})

type DraftSession = Stream.Success<ReturnType<typeof draftSessionsStream>>[number]

const DraftsTabMessage = UiSchema.TaggedEnum({
	ChangedAuthUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedUserInfo: { user: opaque<UserInfoState>() },
	ChangedDraftTasks: { drafts: opaque<ReadonlyArray<TaskDraft>>() },
	ChangedDraftSessions: { sessions: opaque<ReadonlyArray<DraftSession>>() },
	ChangedHasFocusedSession: { hasFocusedSession: Schema.Boolean },
	ChangedHasFocusedTaskDraft: { hasFocusedTaskDraft: Schema.Boolean },
	ChangedEditingSessionId: { sessionId: Schema.NullOr(Schema.String) },
	ChangedArchiveBinding: { binding: opaque<ArchiveKeybinding>() },
	PressedSessionTableHotkey: { action: opaque<SessionTableHotkeyAction>() },
	PressedEnterOnTaskDraft: { draftId: Schema.String },
	PressedArchiveOnTaskDraft: { draftId: Schema.String },
	PressedArchiveAdoptionKey: {},
	ClickedTaskDraftRow: { taskId: Schema.String },
	EnteredTaskDraftRow: { taskId: Schema.String },
	RequestedArchiveTaskDraft: { taskId: Schema.String },
	RequestedChangeEditingSessionTable: { sessionId: Schema.NullOr(Schema.String) },
	RequestedSaveTitleSessionTable: { sessionId: Schema.String, title: Schema.String },
	ClickedSessionRow: { sessionId: Schema.String },
	EnteredSessionRow: { sessionId: Schema.String },
	RequestedOpenArchiveDialogSessionTable: { sessionId: Schema.String },
	RequestedOpenBypassDialogSessionTable: { sessionId: Schema.String },
	CompletedRequestBypass: { sessionId: Schema.String, opens: Schema.Boolean },
	ConfirmedBypassPermissionsDialog: {},
	RequestedCloseBypassPermissionsDialog: {},
})

const taskActionsNow = () => {
	const sync = readBridge(SyncBridge)
	const syncInternal = readBridge(SyncInternalBridge)
	if (sync === null || syncInternal === null) {
		return null
	}
	return buildTaskActions(sync, syncInternal, readApi().client)
}

const ResumeTaskDraft = Command.make(
	'app/sessions-page/ResumeTaskDraft',
	{ args: { draftId: Schema.String } },
	({ draftId }) => navigate({ to: '/tasks/new', search: { draftId } }).pipe(Effect.as(Component.noop)),
)

// Focus task draft on hover: mouse focus is ignored until the mouse has actually moved.
const FocusTaskDraftOnMouse = Command.make(
	'app/sessions-page/FocusTaskDraftOnMouse',
	{ args: { draftId: Schema.String } },
	({ draftId }) =>
		Effect.sync(() => {
			if (useFocusStore.getState().focusSource !== 'mouse') {
				return
			}
			useFocusStore.getState().setFocusedTaskDraftId(draftId, 'mouse')
		}).pipe(Effect.as(Component.noop)),
)

// Archive the task draft (soft delete) with an undo toast, then move the focus to the next draft, or the previous one at the end.
const ArchiveTaskDraft = Command.make(
	'app/sessions-page/ArchiveTaskDraft',
	{
		args: {
			draftId: Schema.String,
			draftName: Schema.String,
			orderedDraftIds: Schema.Array(Schema.String),
		},
	},
	({ draftId, draftName, orderedDraftIds }) =>
		Effect.suspend(() => {
			const taskActions = taskActionsNow()
			if (taskActions === null) {
				return Effect.die(new Error('useTaskActions must be used within a SyncProvider'))
			}
			return Effect.sync(() => {
				taskActions.archiveTask({ taskId: draftId, archived: true, cascadeToSessions: false })

				showUndoToast({
					type: 'archive_task',
					entityId: draftId,
					title: 'Draft Archived',
					description: draftName,
					onUndo: () => {
						taskActions.archiveTask({ taskId: draftId, archived: false, cascadeToSessions: false })
					},
				})

				const currentFocusedId = useFocusStore.getState().focusedTaskDraftId
				if (currentFocusedId === draftId) {
					const currentIndex = orderedDraftIds.indexOf(draftId)
					const nextDraftId = orderedDraftIds[currentIndex + 1] || orderedDraftIds[currentIndex - 1]
					useFocusStore.getState().setFocusedTaskDraftId(nextDraftId ?? null, 'keyboard')
				}
			})
		}).pipe(Effect.as(Component.noop)),
)

// j/k, gg and G walk across both draft tables through the focus store: the task drafts, then the session drafts.
const FocusDraftTables = Command.make(
	'app/sessions-page/FocusDraftTables',
	{
		args: {
			direction: Schema.Literals(['next', 'previous', 'first', 'last']),
			taskDraftIds: Schema.Array(Schema.String),
			sessionDraftIds: Schema.Array(Schema.String),
		},
	},
	({ direction, taskDraftIds, sessionDraftIds }) =>
		Effect.sync(() => {
			const taskDraftItems = taskDraftIds.map((id) => ({ id }))
			const sessionDraftItems = sessionDraftIds.map((id) => ({ id }))
			const focusStore = useFocusStore.getState()
			if (direction === 'next') {
				focusStore.focusNextDraft(taskDraftItems, sessionDraftItems)
				return
			}
			if (direction === 'previous') {
				focusStore.focusPrevDraft(taskDraftItems, sessionDraftItems)
				return
			}
			if (direction === 'first') {
				const firstTaskDraft = taskDraftItems[0]
				const firstSessionDraft = sessionDraftItems[0]
				if (firstTaskDraft) {
					focusStore.setFocusedSessionId(null, 'keyboard')
					focusStore.setFocusedTaskDraftId(firstTaskDraft.id, 'keyboard')
				} else if (firstSessionDraft) {
					focusStore.setFocusedTaskDraftId(null, 'keyboard')
					focusStore.setFocusedSessionId(firstSessionDraft.id, 'keyboard')
				}
				return
			}
			const lastSessionDraft = sessionDraftItems.at(-1)
			const lastTaskDraft = taskDraftItems.at(-1)
			if (lastSessionDraft) {
				focusStore.setFocusedTaskDraftId(null, 'keyboard')
				focusStore.setFocusedSessionId(lastSessionDraft.id, 'keyboard')
			} else if (lastTaskDraft) {
				focusStore.setFocusedSessionId(null, 'keyboard')
				focusStore.setFocusedTaskDraftId(lastTaskDraft.id, 'keyboard')
			}
		}).pipe(Effect.as(Component.noop)),
)

// `useSessionRowActions`' `handleOpenBypassSessionDialog(session)`: it switches bypass off at once, or asks for the confirmation dialog.
const RequestBypass = Command.make(
	'app/sessions-page/DraftsRequestBypass',
	{ args: { user: opaque<UserInfoState>(), session: opaque<TableSession>() } },
	({ user, session }) =>
		requestBypassPermissions(user, session).pipe(
			Effect.map((opens) => DraftsTabMessage.CompletedRequestBypass({ sessionId: session.id, opens })),
		),
)

const DraftsTabModel = Schema.Struct({
	authUserId: Schema.NullOr(Schema.String),
	user: opaque<UserInfoState>(),
	draftTasks: opaque<ReadonlyArray<TaskDraft>>(),
	draftSessions: opaque<ReadonlyArray<DraftSession>>(),
	hasFocusedSession: Schema.Boolean,
	hasFocusedTaskDraft: Schema.Boolean,
	editingSessionId: Schema.NullOr(Schema.String),
	binding: opaque<ArchiveKeybinding>(),
	// The bypass confirmation dialog of `useSessionRowActions`.
	bypass: Schema.Struct({ open: Schema.Boolean, sessionIds: Schema.Array(Schema.String) }),
})
type DraftsTabModel = typeof DraftsTabModel.Type

const tableDraftSessionsOf = (model: DraftsTabModel): TableSession[] => model.draftSessions.map(toTableSession)

const draftNameOf = (draft: { readonly name: string | null } | undefined): string => draft?.name || 'Untitled Draft'

const tableDraftTasksOf = (model: DraftsTabModel): TableTask[] =>
	model.draftTasks.map((draft) => ({
		id: draft.id,
		name: draftNameOf(draft),
		lastActivityAt: draft.updated_at ? new Date(Number(draft.updated_at)).toISOString() : '',
		created_at: draft.created_at ? Number(draft.created_at) : undefined,
		sessionCount: 0,
		is_draft: true,
	}))

const archiveDraftCommandOf = (model: DraftsTabModel, draftId: string) =>
	ArchiveTaskDraft.make({
		draftId,
		draftName: draftNameOf(model.draftTasks.find((draft) => draft.id === draftId)),
		orderedDraftIds: model.draftTasks.map((draft) => draft.id),
	})

const focusedTaskDraftId = (): string | null => useFocusStore.getState().focusedTaskDraftId

// A press on the focused task draft carries its id, read at the press, and does nothing without one.
const focusedTaskDraftPress = <A>(press: Stream.Stream<A>): Stream.Stream<string> =>
	press.pipe(
		Stream.flatMap(() => {
			const draftId = focusedTaskDraftId()
			return draftId === null ? Stream.empty : Stream.make(draftId)
		}),
	)

const taskDraftHotkeyOptions = { scopes: [HOTKEY_SCOPES.SESSIONS_LIST] }

/**
 * The Drafts tab on the sessions list page: task drafts and session drafts. Owns its data, the resume/archive draft
 * actions, row actions for the session-draft table, and the cross-table j/k focus navigation. It shows an empty state
 * while there are no drafts.
 * Draw it as `DraftsTab(h, { props: { paletteIcons? } })`.
 */
export const DraftsTab = Html.component({
	name: 'DraftsTab',
	props: DraftsTabProps,
	model: DraftsTabModel,
	message: DraftsTabMessage,
	restore: false,
}).make({
	init: () => ({
		authUserId: userIdNow(),
		user: noUser,
		draftTasks: [],
		draftSessions: [],
		hasFocusedSession: readHasFocusedSession(),
		hasFocusedTaskDraft: focusedTaskDraftId() !== null,
		editingSessionId: readEditingSessionId(),
		binding: readArchiveBinding(),
		bypass: { open: false, sessionIds: [] },
	}),
	update: {
		ChangedAuthUserId: ($, { userId }) => $.evolve({ authUserId: userId }),
		ChangedUserInfo: ($, { user }) => $.evolve({ user }),
		ChangedDraftTasks: ($, { drafts }) => $.evolve({ draftTasks: drafts }),
		ChangedDraftSessions: ($, { sessions }) => $.evolve({ draftSessions: sessions }),
		ChangedHasFocusedSession: ($, { hasFocusedSession }) => $.evolve({ hasFocusedSession }),
		ChangedHasFocusedTaskDraft: ($, { hasFocusedTaskDraft }) => $.evolve({ hasFocusedTaskDraft }),
		ChangedEditingSessionId: ($, { sessionId }) => $.evolve({ editingSessionId: sessionId }),
		ChangedArchiveBinding: ($, { binding }) => $.evolve({ binding }),
		PressedSessionTableHotkey: ($, { action }) => {
			const sessions = tableDraftSessionsOf($.model)
			const user = $.model.user
			const taskDraftIds = $.model.draftTasks.map((draft) => draft.id)
			const sessionDraftIds = sessions.map((session) => session.id)
			const sessionOf = (sessionId: string) => sessions.find((candidate) => candidate.id === sessionId)
			const focusDrafts = (direction: 'next' | 'previous' | 'first' | 'last') =>
				$.run(FocusDraftTables.make({ direction, taskDraftIds, sessionDraftIds }))
			return SessionTableHotkeyAction.$match(action, {
				FocusNext: () => focusDrafts('next'),
				FocusPrevious: () => focusDrafts('previous'),
				FocusFirst: () => focusDrafts('first'),
				FocusLast: () => focusDrafts('last'),
				Activate: ({ sessionId }) => {
					const session = sessionOf(sessionId)
					if (session === undefined) {
						return $.model
					}
					return session.status === 'draft'
						? $.run(OpenSessionDraft.make({ session }))
						: $.run(OpenSession.make({ sessionId }))
				},
				StartEdit: ({ sessionId }) =>
					sessionOf(sessionId) === undefined ? $.model : $.run(EditSessionTitle.make({ sessionId })),
				ArchiveOrDiscard: ({ sessionId }) =>
					sessionOf(sessionId) === undefined
						? $.model
						: $.run(ArchiveOrDiscardSession.make({ user, sessions, sessionId })),
				BypassPermissions: ({ sessionId }) => {
					const session = sessionOf(sessionId)
					return session === undefined ? $.model : $.run(RequestBypass.make({ user, session }))
				},
				AutoAcceptEdits: ({ sessionId }) => $.run(ToggleAutoAccept.make({ user, sessions, sessionId })),
				CopyUrl: ({ sessionId }) => $.run(CopySessionUrl.make({ sessions, sessionId })),
				ExplainArchiveBinding: () => $.run(ExplainArchiveBinding.make({})),
			})
		},
		PressedEnterOnTaskDraft: ($, { draftId }) => $.run(ResumeTaskDraft.make({ draftId })),
		PressedArchiveOnTaskDraft: ($, { draftId }) => $.run(archiveDraftCommandOf($.model, draftId)),
		PressedArchiveAdoptionKey: ($) => $.run(ExplainArchiveBinding.make({})),
		ClickedTaskDraftRow: ($, { taskId }) => $.run(ResumeTaskDraft.make({ draftId: taskId })),
		EnteredTaskDraftRow: ($, { taskId }) => $.run(FocusTaskDraftOnMouse.make({ draftId: taskId })),
		RequestedArchiveTaskDraft: ($, { taskId }) => $.run(archiveDraftCommandOf($.model, taskId)),
		RequestedChangeEditingSessionTable: ($, { sessionId }) => $.run(EditSessionTitle.make({ sessionId })),
		RequestedSaveTitleSessionTable: ($, { sessionId, title }) =>
			$.run(SaveSessionTitle.make({ user: $.model.user, sessionId, title })),
		ClickedSessionRow: ($, { sessionId }) => {
			const session = tableDraftSessionsOf($.model).find((candidate) => candidate.id === sessionId)
			if (session === undefined) {
				return $.model
			}
			return session.status === 'draft'
				? $.run(OpenSessionDraft.make({ session }))
				: $.run(OpenSession.make({ sessionId }))
		},
		EnteredSessionRow: ($, { sessionId }) => $.run(FocusSessionUnderPointer.make({ sessionId })),
		RequestedOpenArchiveDialogSessionTable: ($, { sessionId }) =>
			$.run(
				ArchiveOrDiscardSession.make({
					user: $.model.user,
					sessions: tableDraftSessionsOf($.model),
					sessionId,
				}),
			),
		RequestedOpenBypassDialogSessionTable: ($, { sessionId }) => {
			const session = tableDraftSessionsOf($.model).find((candidate) => candidate.id === sessionId)
			return session === undefined ? $.model : $.run(RequestBypass.make({ user: $.model.user, session }))
		},
		CompletedRequestBypass: ($, { sessionId, opens }) =>
			opens ? $.evolve({ bypass: { open: true, sessionIds: [sessionId] } }) : $.model,
		// `handleBypassConfirm`: the dialog closes and forgets the sessions, then the change runs.
		ConfirmedBypassPermissionsDialog: ($) =>
			$.evolve({ bypass: { open: false, sessionIds: [] } }).run(
				ConfirmBypass.make({ user: $.model.user, sessionIds: $.model.bypass.sessionIds }),
			),
		RequestedCloseBypassPermissionsDialog: ($) => $.evolve({ bypass: (bypass) => ({ ...bypass, open: false }) }),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'auth-user-id',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ user }) => user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => DraftsTabMessage.ChangedAuthUserId({ userId })),
			),
		),
		Subscription.make(
			'user-info',
			userInfoStream().pipe(Stream.map((user) => DraftsTabMessage.ChangedUserInfo({ user }))),
		),
		Subscription.make('draft-tasks', [model.authUserId], ([userId]) =>
			draftTasksStream(userId).pipe(Stream.map((drafts) => DraftsTabMessage.ChangedDraftTasks({ drafts }))),
		),
		Subscription.make('draft-sessions', [model.authUserId], ([userId]) =>
			draftSessionsStream(userId).pipe(
				Stream.map((sessions) => DraftsTabMessage.ChangedDraftSessions({ sessions })),
			),
		),
		Subscription.make(
			'has-focused-session',
			hasFocusedSessionStream().pipe(
				Stream.map((hasFocusedSession) => DraftsTabMessage.ChangedHasFocusedSession({ hasFocusedSession })),
			),
		),
		Subscription.make(
			'has-focused-task-draft',
			zustandStream(useFocusStore, (state) => state.focusedTaskDraftId !== null).pipe(
				Stream.map((hasFocusedTaskDraft) =>
					DraftsTabMessage.ChangedHasFocusedTaskDraft({ hasFocusedTaskDraft }),
				),
			),
		),
		Subscription.make(
			'editing-session-id',
			editingSessionIdStream().pipe(
				Stream.map((sessionId) => DraftsTabMessage.ChangedEditingSessionId({ sessionId })),
			),
		),
		Subscription.make(
			'archive-binding',
			archiveBindingStream().pipe(Stream.map((binding) => DraftsTabMessage.ChangedArchiveBinding({ binding }))),
		),
		// Session-draft table hotkeys; j/k navigate across both draft tables via the store.
		Subscription.make(
			'session-table-hotkeys',
			[
				model.binding,
				model.editingSessionId !== null,
				model.hasFocusedSession,
				hasCopyableSessions(tableDraftSessionsOf(model)),
			],
			([binding, isEditing, hasFocus, hasCopyable]) =>
				sessionTableHotkeyStream({
					scope: HOTKEY_SCOPES.SESSIONS_LIST,
					binding,
					isEditing,
					hasFocus,
					hasCopyable,
				}).pipe(Stream.map((action) => DraftsTabMessage.PressedSessionTableHotkey({ action }))),
		),
		// Enter - Resume editing focused task draft.
		model.hasFocusedTaskDraft &&
			Subscription.make(
				'task-draft-enter',
				focusedTaskDraftPress(hotkeyStream('enter', { ...taskDraftHotkeyOptions, preventDefault: true })).pipe(
					Stream.map((draftId) => DraftsTabMessage.PressedEnterOnTaskDraft({ draftId })),
				),
			),
		// Archive focused task draft (settings-selected binding).
		model.hasFocusedTaskDraft &&
			Subscription.make('task-draft-archive', [model.binding], ([binding]) =>
				focusedTaskDraftPress(archiveHotkeyStream(binding, taskDraftHotkeyOptions)).pipe(
					Stream.map((draftId) => DraftsTabMessage.PressedArchiveOnTaskDraft({ draftId })),
				),
			),
		archiveFallbackEnabled(model.binding, model.hasFocusedTaskDraft) &&
			Subscription.make(
				'task-draft-archive-adoption',
				archiveAdoptionHotkeyStream(taskDraftHotkeyOptions).pipe(
					Stream.map(() => DraftsTabMessage.PressedArchiveAdoptionKey()),
				),
			),
		// `<HotkeyScopeBoundary isActive={bypassDialogOpen}>`.
		model.bypass.open &&
			Subscription.make(
				'bypass-permissions-scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.BYPASS_PERMISSIONS_DIALOG,
					rootScopeDisabled: true,
					componentName: 'BypassPermissionsDialog',
				}),
			),
	],
	view: (h, model) => {
		const tableDraftTasks = tableDraftTasksOf(model)
		const tableDraftSessions = tableDraftSessionsOf(model)
		const hasTaskDrafts = tableDraftTasks.length > 0
		const hasSessionDrafts = tableDraftSessions.length > 0

		if (!hasTaskDrafts && !hasSessionDrafts) {
			return h.div
				.class('flex flex-col items-center justify-center h-full py-16 text-muted-foreground')
				.children(
					Icon(h, 'Inbox', Inbox, { class: 'w-12 h-12 mb-4 opacity-50' }),
					h.p.class('text-lg font-medium mb-2').children('No drafts'),
					h.p.class('text-sm').children('Saved task and session drafts will appear here'),
				)
		}

		const sectionTitle = (title: string) =>
			h.h3
				.class('text-sm font-medium text-muted-foreground px-4 py-2 border-b flex items-center gap-2')
				.children(Icon(h, 'FileText', FileText, { class: 'w-4 h-4' }), title)

		return h.div.class('flex flex-col gap-6').children(
			// Task Drafts Section
			hasTaskDrafts &&
				h.div.children(
					sectionTitle('Task Drafts'),
					TaskTable(h, {
						props: {
							tasks: tableDraftTasks,
							focus: { mode: 'store', cursor: 'task-draft' },
							hideLiveIndicators: true,
							hideActionMenu: false,
							canArchive: true,
							canCreateSession: false,
							canManagePermissions: false,
							paletteIcons: h.props.paletteIcons,
						},
						onEmit: {
							ClickedRow: ({ taskId }) => DraftsTabMessage.ClickedTaskDraftRow({ taskId }),
							EnteredRow: ({ taskId }) => DraftsTabMessage.EnteredTaskDraftRow({ taskId }),
							LeftRow: () => undefined,
							RequestedArchiveTask: ({ taskId }) =>
								DraftsTabMessage.RequestedArchiveTaskDraft({ taskId }),
							RequestedCreateSession: () => undefined,
							RequestedManagePermissions: () => undefined,
						},
					}),
				),
			// Session Drafts Section
			hasSessionDrafts &&
				h.div.children(
					sectionTitle('Session Drafts'),
					SessionTable(h, {
						props: {
							sessions: tableDraftSessions,
							focusCursor: 'session',
							isArchivedView: false,
							isDraftsView: true,
							hideTaskColumn: false,
							compactMode: false,
							editingSessionId: model.editingSessionId,
							controlsEditing: true,
							isShareLinkHidden: false,
							isArchiveActionHidden: false,
							isBypassActionHidden: false,
							showCreatedBy: false,
							stickyHeader: false,
						},
						onEmit: {
							RequestedChangeEditing: ({ sessionId }) =>
								DraftsTabMessage.RequestedChangeEditingSessionTable({ sessionId }),
							RequestedSaveTitle: ({ sessionId, title }) =>
								DraftsTabMessage.RequestedSaveTitleSessionTable({ sessionId, title }),
							ClickedRow: ({ sessionId }) => DraftsTabMessage.ClickedSessionRow({ sessionId }),
							EnteredRow: ({ sessionId }) => DraftsTabMessage.EnteredSessionRow({ sessionId }),
							// `handleBlurSession` did nothing.
							LeftRow: () => undefined,
							RequestedOpenArchiveDialog: ({ sessionId }) =>
								DraftsTabMessage.RequestedOpenArchiveDialogSessionTable({ sessionId }),
							RequestedOpenBypassDialog: ({ sessionId }) =>
								DraftsTabMessage.RequestedOpenBypassDialogSessionTable({ sessionId }),
							RequestedCreateSession: () => undefined,
							RequestedOpenCommandPalette: () => undefined,
							RequestedNavigateToSessions: () => undefined,
						},
					}),
				),
			BypassPermissionsDialog(h, {
				props: {
					open: model.bypass.open,
					sessionCount: model.bypass.sessionIds.length,
					hotkeyScope: HOTKEY_SCOPES.BYPASS_PERMISSIONS_DIALOG,
				},
				onEmit: {
					Confirmed: () => DraftsTabMessage.ConfirmedBypassPermissionsDialog(),
					RequestedClose: () => DraftsTabMessage.RequestedCloseBypassPermissionsDialog(),
				},
			}),
		)
	},
})
