import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { BypassPermissionsDialog } from '@humanlayer/ui/components/bypass-permissions-dialog.ui'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { SessionTable } from '@/components/session-table/SessionTable.ui'
import type { TableSession } from '@/components/session-table/types'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { navigate } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { archiveBindingStream, readArchiveBinding } from '@/hooks/hotkeys/useArchiveHotkey.ui'
import { type ActiveSession, activeSessionsStream } from '@/hooks/live-queries/useActiveSessions.ui'
import { type CommandPaletteAction, useCommandPaletteStore } from '@/hooks/stores/commandPaletteStore'
import { useFocusStore } from '@/hooks/stores/focusStore'
import type { ArchiveKeybinding } from '@/hooks/stores/settingsStore'
import { useUnreadStore } from '@/hooks/stores/unreadStore'
import { commandPaletteSelectionStream } from '@/hooks/useCommandPaletteAction.ui'
import {
	activateDraft,
	activateSession,
	archiveOrDiscardSessionById,
	confirmBypassPermissions,
	editingSessionIdStream,
	focusFirstSession,
	focusLastSession,
	focusNextSession,
	focusPreviousSession,
	focusSessionOnMouse,
	readEditingSessionId,
	requestBypassPermissions,
	saveSessionTitle,
	setEditingSessionId,
	toggleAutoAcceptEdits,
} from '@/hooks/useSessionRowActions.ui'
import {
	copyFocusedSessionUrl,
	explainArchiveBinding,
	hasFocusedSessionStream,
	readHasFocusedSession,
	SessionTableHotkeyAction,
	sessionTableHotkeyStream,
} from '@/hooks/useSessionTableHotkeys.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'
import { toTableSession } from '@/utils/session-transforms'

type PaletteIcon = CommandPaletteAction['icon']

// The palette's `icon` is a React component until the palette is ported: the React adapter passes it in.
export interface ActiveSessionsTabPaletteIcons {
	readonly archive: PaletteIcon
}

export const ActiveSessionsTabProps = Schema.Struct({
	paletteIcons: Schema.optional(opaque<ActiveSessionsTabPaletteIcons>()),
})

// The row actions both tabs of the sessions page share: each is the hook's callback as a Command that reports nothing.
export const noUser: UserInfoState = {
	dbOrganizationId: undefined,
	userId: undefined,
	commitTrackingEnabled: false,
	prTrackingEnabled: false,
	isLoading: true,
}

export const userIdNow = (): string | null => (hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null)

export const FocusSessionUnderPointer = Command.make(
	'app/sessions-page/FocusSessionUnderPointer',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) => focusSessionOnMouse(sessionId).pipe(Effect.as(Component.noop)),
)

export const OpenSession = Command.make(
	'app/sessions-page/OpenSession',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) => activateSession(sessionId).pipe(Effect.as(Component.noop)),
)

export const OpenSessionDraft = Command.make(
	'app/sessions-page/OpenSessionDraft',
	{ args: { session: opaque<TableSession>() } },
	({ session }) => activateDraft(session).pipe(Effect.as(Component.noop)),
)

export const EditSessionTitle = Command.make(
	'app/sessions-page/EditSessionTitle',
	{ args: { sessionId: Schema.NullOr(Schema.String) } },
	({ sessionId }) => setEditingSessionId(sessionId).pipe(Effect.as(Component.noop)),
)

export const SaveSessionTitle = Command.make(
	'app/sessions-page/SaveSessionTitle',
	{ args: { user: opaque<UserInfoState>(), sessionId: Schema.String, title: Schema.String } },
	({ user, sessionId, title }) => saveSessionTitle(user, sessionId, title).pipe(Effect.as(Component.noop)),
)

export const ArchiveOrDiscardSession = Command.make(
	'app/sessions-page/ArchiveOrDiscardSession',
	{
		args: {
			user: opaque<UserInfoState>(),
			sessions: opaque<ReadonlyArray<TableSession>>(),
			sessionId: Schema.String,
		},
	},
	({ user, sessions, sessionId }) =>
		archiveOrDiscardSessionById(user, sessions, sessionId).pipe(Effect.as(Component.noop)),
)

export const ConfirmBypass = Command.make(
	'app/sessions-page/ConfirmBypass',
	{ args: { user: opaque<UserInfoState>(), sessionIds: Schema.Array(Schema.String) } },
	({ user, sessionIds }) => confirmBypassPermissions(user, sessionIds).pipe(Effect.as(Component.noop)),
)

export const ToggleAutoAccept = Command.make(
	'app/sessions-page/ToggleAutoAccept',
	{
		args: {
			user: opaque<UserInfoState>(),
			sessions: opaque<ReadonlyArray<TableSession>>(),
			sessionId: Schema.String,
		},
	},
	({ user, sessions, sessionId }) => toggleAutoAcceptEdits(user, sessions, sessionId).pipe(Effect.as(Component.noop)),
)

export const CopySessionUrl = Command.make(
	'app/sessions-page/CopySessionUrl',
	{ args: { sessions: opaque<ReadonlyArray<TableSession>>(), sessionId: Schema.String } },
	({ sessions, sessionId }) => copyFocusedSessionUrl(sessions, sessionId).pipe(Effect.as(Component.noop)),
)

export const ExplainArchiveBinding = Command.make('app/sessions-page/ExplainArchiveBinding', {}, () =>
	explainArchiveBinding.pipe(Effect.as(Component.noop)),
)

export const OpenCommandPalette = Command.make('app/sessions-page/OpenCommandPalette', {}, () =>
	Effect.sync(() => {
		useCommandPaletteStore.getState().open()
	}).pipe(Effect.as(Component.noop)),
)

// The empty state's "Create Session" and the draft-less "Back to Sessions".
export const CreateDraftSession = Command.make('app/sessions-page/CreateDraftSession', {}, () =>
	navigate({ to: '/sessions/draft' }).pipe(Effect.as(Component.noop)),
)

export const NavigateToSessionsTab = Command.make('app/sessions-page/NavigateToSessionsTab', {}, () =>
	navigate({ to: '/sessions', search: { tab: 'sessions' } }).pipe(Effect.as(Component.noop)),
)

// The list's j/k, gg and G.
const FocusSessionList = Command.make(
	'app/sessions-page/FocusSessionList',
	{
		args: {
			direction: Schema.Literals(['next', 'previous', 'first', 'last']),
			sessions: opaque<ReadonlyArray<TableSession>>(),
		},
	},
	({ direction, sessions }) => {
		const focus = {
			next: focusNextSession,
			previous: focusPreviousSession,
			first: focusFirstSession,
			last: focusLastSession,
		}[direction]
		return focus(sessions).pipe(Effect.as(Component.noop))
	},
)

const ActiveSessionsTabMessage = UiSchema.TaggedEnum({
	ChangedAuthUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedUserInfo: { user: opaque<UserInfoState>() },
	ChangedActiveSessions: { sessions: opaque<ReadonlyArray<ActiveSession>>() },
	ChangedUnreadSessionIds: { sessionIds: opaque<ReadonlySet<string>>() },
	ChangedHasFocusedSession: { hasFocusedSession: Schema.Boolean },
	ChangedEditingSessionId: { sessionId: Schema.NullOr(Schema.String) },
	ChangedArchiveBinding: { binding: opaque<ArchiveKeybinding>() },
	SelectedArchivePaletteAction: { sessionId: Schema.String },
	PressedSessionTableHotkey: { action: opaque<SessionTableHotkeyAction>() },
	RequestedChangeEditingSessionTable: { sessionId: Schema.NullOr(Schema.String) },
	RequestedSaveTitleSessionTable: { sessionId: Schema.String, title: Schema.String },
	ClickedSessionRow: { sessionId: Schema.String },
	EnteredSessionRow: { sessionId: Schema.String },
	RequestedOpenArchiveDialogSessionTable: { sessionId: Schema.String },
	RequestedOpenBypassDialogSessionTable: { sessionId: Schema.String },
	RequestedCreateSessionSessionTable: {},
	RequestedOpenCommandPaletteSessionTable: {},
	RequestedNavigateToSessionsSessionTable: {},
	CompletedRequestBypass: { sessionId: Schema.String, opens: Schema.Boolean },
	ConfirmedBypassPermissionsDialog: {},
	RequestedCloseBypassPermissionsDialog: {},
})

// `useSessionRowActions`' `handleOpenBypassSessionDialog(session)`: it switches bypass off at once, or asks for the confirmation dialog.
const RequestBypass = Command.make(
	'app/sessions-page/ActiveRequestBypass',
	{ args: { user: opaque<UserInfoState>(), session: opaque<TableSession>() } },
	({ user, session }) =>
		requestBypassPermissions(user, session).pipe(
			Effect.map((opens) => ActiveSessionsTabMessage.CompletedRequestBypass({ sessionId: session.id, opens })),
		),
)

const ActiveSessionsTabModel = Schema.Struct({
	authUserId: Schema.NullOr(Schema.String),
	user: opaque<UserInfoState>(),
	activeSessions: opaque<ReadonlyArray<ActiveSession>>(),
	unreadSessionIds: opaque<ReadonlySet<string>>(),
	hasFocusedSession: Schema.Boolean,
	editingSessionId: Schema.NullOr(Schema.String),
	binding: opaque<ArchiveKeybinding>(),
	// The bypass confirmation dialog of `useSessionRowActions`.
	bypass: Schema.Struct({ open: Schema.Boolean, sessionIds: Schema.Array(Schema.String) }),
})
type ActiveSessionsTabModel = typeof ActiveSessionsTabModel.Type

const sessionsOf = (model: ActiveSessionsTabModel): TableSession[] =>
	model.activeSessions.map((session) => ({
		...toTableSession(session),
		isUnread: model.unreadSessionIds.has(session.id),
	}))

/**
 * The Sessions tab on the sessions list page: the active (non-draft, non-archived) owned sessions table. Owns its data, row
 * actions, hotkeys, and the bypass-permissions dialog. React drew a fragment of the table and the dialog: the one `contents`
 * box encloses the table and the dialog's top-layer popup.
 * Draw it as `ActiveSessionsTab(h, { props: { paletteIcons? } })`.
 */
export const ActiveSessionsTab = Html.component({
	name: 'ActiveSessionsTab',
	props: ActiveSessionsTabProps,
	model: ActiveSessionsTabModel,
	message: ActiveSessionsTabMessage,
	restore: false,
}).make({
	init: () => ({
		authUserId: userIdNow(),
		user: noUser,
		activeSessions: [],
		unreadSessionIds: useUnreadStore.getState().unreadSessionIds,
		hasFocusedSession: readHasFocusedSession(),
		editingSessionId: readEditingSessionId(),
		binding: readArchiveBinding(),
		bypass: { open: false, sessionIds: [] },
	}),
	update: {
		ChangedAuthUserId: ($, { userId }) => $.evolve({ authUserId: userId }),
		ChangedUserInfo: ($, { user }) => $.evolve({ user }),
		ChangedActiveSessions: ($, { sessions }) => $.evolve({ activeSessions: sessions }),
		ChangedUnreadSessionIds: ($, { sessionIds }) => $.evolve({ unreadSessionIds: sessionIds }),
		ChangedHasFocusedSession: ($, { hasFocusedSession }) => $.evolve({ hasFocusedSession }),
		ChangedEditingSessionId: ($, { sessionId }) => $.evolve({ editingSessionId: sessionId }),
		ChangedArchiveBinding: ($, { binding }) => $.evolve({ binding }),
		SelectedArchivePaletteAction: ($, { sessionId }) =>
			$.run(ArchiveOrDiscardSession.make({ user: $.model.user, sessions: sessionsOf($.model), sessionId })),
		PressedSessionTableHotkey: ($, { action }) => {
			const sessions = sessionsOf($.model)
			const user = $.model.user
			const sessionOf = (sessionId: string) => sessions.find((candidate) => candidate.id === sessionId)
			return SessionTableHotkeyAction.$match(action, {
				FocusNext: () => $.run(FocusSessionList.make({ direction: 'next', sessions })),
				FocusPrevious: () => $.run(FocusSessionList.make({ direction: 'previous', sessions })),
				FocusFirst: () => $.run(FocusSessionList.make({ direction: 'first', sessions })),
				FocusLast: () => $.run(FocusSessionList.make({ direction: 'last', sessions })),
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
		RequestedChangeEditingSessionTable: ($, { sessionId }) => $.run(EditSessionTitle.make({ sessionId })),
		RequestedSaveTitleSessionTable: ($, { sessionId, title }) =>
			$.run(SaveSessionTitle.make({ user: $.model.user, sessionId, title })),
		ClickedSessionRow: ($, { sessionId }) => {
			const session = sessionsOf($.model).find((candidate) => candidate.id === sessionId)
			if (session === undefined) {
				return $.model
			}
			return session.status === 'draft'
				? $.run(OpenSessionDraft.make({ session }))
				: $.run(OpenSession.make({ sessionId }))
		},
		EnteredSessionRow: ($, { sessionId }) => $.run(FocusSessionUnderPointer.make({ sessionId })),
		RequestedOpenArchiveDialogSessionTable: ($, { sessionId }) =>
			$.run(ArchiveOrDiscardSession.make({ user: $.model.user, sessions: sessionsOf($.model), sessionId })),
		RequestedOpenBypassDialogSessionTable: ($, { sessionId }) => {
			const session = sessionsOf($.model).find((candidate) => candidate.id === sessionId)
			return session === undefined ? $.model : $.run(RequestBypass.make({ user: $.model.user, session }))
		},
		RequestedCreateSessionSessionTable: ($) => $.run(CreateDraftSession.make({})),
		RequestedOpenCommandPaletteSessionTable: ($) => $.run(OpenCommandPalette.make({})),
		RequestedNavigateToSessionsSessionTable: ($) => $.run(NavigateToSessionsTab.make({})),
		CompletedRequestBypass: ($, { sessionId, opens }) =>
			opens ? $.evolve({ bypass: { open: true, sessionIds: [sessionId] } }) : $.model,
		// `handleBypassConfirm`: the dialog closes and forgets the sessions, then the change runs.
		ConfirmedBypassPermissionsDialog: ($) =>
			$.evolve({ bypass: { open: false, sessionIds: [] } }).run(
				ConfirmBypass.make({ user: $.model.user, sessionIds: $.model.bypass.sessionIds }),
			),
		RequestedCloseBypassPermissionsDialog: ($) => $.evolve({ bypass: (bypass) => ({ ...bypass, open: false }) }),
	},
	subscriptions: ({ props, model }) => [
		Subscription.make(
			'auth-user-id',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ user }) => user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => ActiveSessionsTabMessage.ChangedAuthUserId({ userId })),
			),
		),
		Subscription.make(
			'user-info',
			userInfoStream().pipe(Stream.map((user) => ActiveSessionsTabMessage.ChangedUserInfo({ user }))),
		),
		Subscription.make('active-sessions', [model.authUserId], ([userId]) =>
			activeSessionsStream(userId).pipe(
				Stream.map((sessions) => ActiveSessionsTabMessage.ChangedActiveSessions({ sessions })),
			),
		),
		Subscription.make(
			'unread-session-ids',
			zustandStream(useUnreadStore, (state) => state.unreadSessionIds).pipe(
				Stream.map((sessionIds) => ActiveSessionsTabMessage.ChangedUnreadSessionIds({ sessionIds })),
			),
		),
		Subscription.make(
			'has-focused-session',
			hasFocusedSessionStream().pipe(
				Stream.map((hasFocusedSession) =>
					ActiveSessionsTabMessage.ChangedHasFocusedSession({ hasFocusedSession }),
				),
			),
		),
		Subscription.make(
			'editing-session-id',
			editingSessionIdStream().pipe(
				Stream.map((sessionId) => ActiveSessionsTabMessage.ChangedEditingSessionId({ sessionId })),
			),
		),
		Subscription.make(
			'archive-binding',
			archiveBindingStream().pipe(
				Stream.map((binding) => ActiveSessionsTabMessage.ChangedArchiveBinding({ binding })),
			),
		),
		// Keep one tab-level archive action; its gate changes only on none<->some focus transitions and the press resolves the
		// current ID when it happens.
		model.hasFocusedSession &&
			Subscription.make(
				'palette-archive-session',
				commandPaletteSelectionStream(
					{
						id: 'archive-session',
						label: 'Archive Session',
						icon: props.paletteIcons?.archive,
						shortcut: 'E',
					},
					() => {
						const sessionId = useFocusStore.getState().focusedSessionId
						return sessionId
							? ActiveSessionsTabMessage.SelectedArchivePaletteAction({ sessionId })
							: undefined
					},
				),
			),
		Subscription.make(
			'session-table-hotkeys',
			[
				model.binding,
				model.editingSessionId !== null,
				model.hasFocusedSession,
				model.activeSessions.some((session) => session.status !== 'draft'),
			],
			([binding, isEditing, hasFocus, hasCopyable]) =>
				sessionTableHotkeyStream({
					scope: HOTKEY_SCOPES.SESSIONS_LIST,
					binding,
					isEditing,
					hasFocus,
					hasCopyable,
				}).pipe(Stream.map((action) => ActiveSessionsTabMessage.PressedSessionTableHotkey({ action }))),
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
	view: (h, model) =>
		h.div.class('contents').children(
			SessionTable(h, {
				props: {
					sessions: sessionsOf(model),
					focusCursor: 'session',
					isArchivedView: false,
					isDraftsView: false,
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
						ActiveSessionsTabMessage.RequestedChangeEditingSessionTable({ sessionId }),
					RequestedSaveTitle: ({ sessionId, title }) =>
						ActiveSessionsTabMessage.RequestedSaveTitleSessionTable({ sessionId, title }),
					ClickedRow: ({ sessionId }) => ActiveSessionsTabMessage.ClickedSessionRow({ sessionId }),
					EnteredRow: ({ sessionId }) => ActiveSessionsTabMessage.EnteredSessionRow({ sessionId }),
					// `handleBlurSession` did nothing.
					LeftRow: () => undefined,
					RequestedOpenArchiveDialog: ({ sessionId }) =>
						ActiveSessionsTabMessage.RequestedOpenArchiveDialogSessionTable({ sessionId }),
					RequestedOpenBypassDialog: ({ sessionId }) =>
						ActiveSessionsTabMessage.RequestedOpenBypassDialogSessionTable({ sessionId }),
					RequestedCreateSession: () => ActiveSessionsTabMessage.RequestedCreateSessionSessionTable(),
					RequestedOpenCommandPalette: () =>
						ActiveSessionsTabMessage.RequestedOpenCommandPaletteSessionTable(),
					RequestedNavigateToSessions: () =>
						ActiveSessionsTabMessage.RequestedNavigateToSessionsSessionTable(),
				},
			}),
			BypassPermissionsDialog(h, {
				props: {
					open: model.bypass.open,
					sessionCount: model.bypass.sessionIds.length,
					hotkeyScope: HOTKEY_SCOPES.BYPASS_PERMISSIONS_DIALOG,
				},
				onEmit: {
					Confirmed: () => ActiveSessionsTabMessage.ConfirmedBypassPermissionsDialog(),
					RequestedClose: () => ActiveSessionsTabMessage.RequestedCloseBypassPermissionsDialog(),
				},
			}),
		),
})
