import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { SessionTable } from '@/components/session-table/SessionTable.ui'
import type { TableSession } from '@/components/session-table/types'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { navigate } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { archivedSessionsStream } from '@/hooks/live-queries/useArchivedSessions.ui'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { minimalistLayoutStream } from '@/hooks/use-minimalist-layout.ui'
import { toTableSession } from '@/utils/session-transforms'

const ArchivedSessionsRouteMessage = UiSchema.TaggedEnum({
	ChangedMinimalistLayout: { minimalist: Schema.Boolean },
})

const RedirectToArchivedSettings = Command.make('app/archive/RedirectToArchivedSettings', { args: {} }, () =>
	navigate({ to: '/settings/archived', replace: true }).pipe(Effect.as(Component.noop)),
)

const ArchivedSessionsPageMessage = UiSchema.TaggedEnum({
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedSessions: { sessions: opaque<TableSession[]>() },
	ChangedHasFocusedSession: { hasFocusedSession: Schema.Boolean },
	PressedEscape: {},
	PressedJ: {},
	PressedK: {},
	PressedEnter: {},
	ClickedSessionRow: { sessionId: Schema.String },
	EnteredSessionRow: { sessionId: Schema.String },
	RequestedCreateSessionTable: {},
	RequestedNavigateToSessionsTable: {},
})

const focusSession = (sessionId: string) => {
	useFocusStore.getState().setFocusedArchivedSessionId(sessionId, 'keyboard')
}

const openSession = (sessionId: string) =>
	navigate({ to: '/sessions/$sessionId', params: { sessionId }, search: { from: 'archive-sessions' } })

// Escape - Navigate back to /sessions with sessions tab
const NavigateBack = Command.make('app/archive/NavigateBackFromArchivedSessions', { args: {} }, () =>
	Effect.suspend(() => {
		if (window.history.length > 1) {
			window.history.back()
			return Effect.void
		}
		return navigate({ to: '/sessions', search: { tab: 'sessions' } })
	}).pipe(Effect.as(Component.noop)),
)

// j - Navigate down. Wraps to the first item after the last.
const FocusNextSession = Command.make(
	'app/archive/FocusNextArchivedSession',
	{ args: { ids: Schema.Array(Schema.String) } },
	({ ids }) =>
		Effect.sync(() => {
			const first = ids[0]
			if (first === undefined) {
				return
			}
			const focusedSessionId = useFocusStore.getState().focusedArchivedSessionId
			if (!focusedSessionId) {
				focusSession(first)
				return
			}
			const currentIndex = ids.indexOf(focusedSessionId)
			const nextId = ids[currentIndex >= ids.length - 1 ? 0 : currentIndex + 1]
			if (nextId === undefined) {
				return
			}
			focusSession(nextId)
		}).pipe(Effect.as(Component.noop)),
)

// k - Navigate up. Wraps to the last item before the first.
const FocusPreviousSession = Command.make(
	'app/archive/FocusPreviousArchivedSession',
	{ args: { ids: Schema.Array(Schema.String) } },
	({ ids }) =>
		Effect.sync(() => {
			const last = ids[ids.length - 1]
			if (last === undefined) {
				return
			}
			const focusedSessionId = useFocusStore.getState().focusedArchivedSessionId
			if (!focusedSessionId) {
				focusSession(last)
				return
			}
			const currentIndex = ids.indexOf(focusedSessionId)
			const previousId = ids[currentIndex <= 0 ? ids.length - 1 : currentIndex - 1]
			if (previousId === undefined) {
				return
			}
			focusSession(previousId)
		}).pipe(Effect.as(Component.noop)),
)

// Enter - Activate focused session
const ActivateFocusedSession = Command.make(
	'app/archive/ActivateFocusedArchivedSession',
	{ args: { ids: Schema.Array(Schema.String) } },
	({ ids }) =>
		Effect.suspend(() => {
			const focusedSessionId = useFocusStore.getState().focusedArchivedSessionId
			if (!focusedSessionId || !ids.includes(focusedSessionId)) {
				return Effect.void
			}
			return openSession(focusedSessionId)
		}).pipe(Effect.as(Component.noop)),
)

const ActivateSession = Command.make(
	'app/archive/ActivateArchivedSession',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) => openSession(sessionId).pipe(Effect.as(Component.noop)),
)

// The row under the pointer takes the focus unless the keyboard moved it last.
const FocusSessionUnderPointer = Command.make(
	'app/archive/FocusArchivedSessionUnderPointer',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) =>
		Effect.sync(() => {
			if (useFocusStore.getState().focusSource !== 'mouse') {
				return
			}
			useFocusStore.getState().setFocusedArchivedSessionId(sessionId, 'mouse')
		}).pipe(Effect.as(Component.noop)),
)

const CreateDraftSession = Command.make('app/archive/CreateDraftSession', { args: {} }, () =>
	navigate({ to: '/sessions/draft' }).pipe(Effect.as(Component.noop)),
)

const NavigateToSessions = Command.make('app/archive/NavigateToSessions', { args: {} }, () =>
	navigate({ to: '/sessions' }).pipe(Effect.as(Component.noop)),
)

const ArchivedSessionsPage = Html.component({
	name: 'ArchivedSessionsPage',
	props: Schema.Struct({}),
	model: Schema.Struct({
		userId: Schema.NullOr(Schema.String),
		sessions: opaque<TableSession[]>(),
		hasFocusedSession: Schema.Boolean,
	}),
	message: ArchivedSessionsPageMessage,
}).make({
	init: () => ({
		userId: hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null,
		sessions: [],
		hasFocusedSession: useFocusStore.getState().focusedArchivedSessionId !== null,
	}),
	update: {
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedSessions: ($, { sessions }) => $.evolve({ sessions }),
		ChangedHasFocusedSession: ($, { hasFocusedSession }) => $.evolve({ hasFocusedSession }),
		PressedEscape: ($) => $.run(NavigateBack.make({})),
		PressedJ: ($) => $.run(FocusNextSession.make({ ids: $.model.sessions.map((session) => session.id) })),
		PressedK: ($) => $.run(FocusPreviousSession.make({ ids: $.model.sessions.map((session) => session.id) })),
		PressedEnter: ($) => $.run(ActivateFocusedSession.make({ ids: $.model.sessions.map((session) => session.id) })),
		ClickedSessionRow: ($, { sessionId }) => $.run(ActivateSession.make({ sessionId })),
		EnteredSessionRow: ($, { sessionId }) => $.run(FocusSessionUnderPointer.make({ sessionId })),
		RequestedCreateSessionTable: ($) => $.run(CreateDraftSession.make({})),
		RequestedNavigateToSessionsTable: ($) => $.run(NavigateToSessions.make({})),
	},
	subscriptions: ($) => [
		Subscription.make(
			'archive-sessions-scope',
			hotkeyScopeStream({ scope: HOTKEY_SCOPES.ARCHIVE_SESSIONS, componentName: 'ArchivedSessionsPage' }),
		),
		Subscription.make(
			'user-id',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ user }) => user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => ArchivedSessionsPageMessage.ChangedUserId({ userId })),
			),
		),
		Subscription.make('archived-sessions', [$.model.userId], ([userId]) =>
			archivedSessionsStream(userId).pipe(
				Stream.map((sessions) =>
					ArchivedSessionsPageMessage.ChangedSessions({ sessions: sessions.map(toTableSession) }),
				),
			),
		),
		Subscription.make(
			'focused-archived-session',
			zustandStream(useFocusStore, (state) => state.focusedArchivedSessionId !== null).pipe(
				Stream.map((hasFocusedSession) =>
					ArchivedSessionsPageMessage.ChangedHasFocusedSession({ hasFocusedSession }),
				),
			),
		),
		// Escape - Navigate back to /sessions with sessions tab
		Subscription.make(
			'hotkey:escape',
			hotkeyStream('Escape', { scopes: [HOTKEY_SCOPES.ARCHIVE_SESSIONS], preventDefault: true }).pipe(
				Stream.map(() => ArchivedSessionsPageMessage.PressedEscape()),
			),
		),
		// j - Navigate down
		$.model.sessions.length > 0 &&
			Subscription.make(
				'hotkey:j',
				hotkeyStream('j', { scopes: [HOTKEY_SCOPES.ARCHIVE_SESSIONS], preventDefault: true }).pipe(
					Stream.map(() => ArchivedSessionsPageMessage.PressedJ()),
				),
			),
		// k - Navigate up
		$.model.sessions.length > 0 &&
			Subscription.make(
				'hotkey:k',
				hotkeyStream('k', { scopes: [HOTKEY_SCOPES.ARCHIVE_SESSIONS], preventDefault: true }).pipe(
					Stream.map(() => ArchivedSessionsPageMessage.PressedK()),
				),
			),
		// Enter - Activate focused session
		$.model.hasFocusedSession &&
			Subscription.make(
				'hotkey:enter',
				hotkeyStream('enter', { scopes: [HOTKEY_SCOPES.ARCHIVE_SESSIONS], preventDefault: true }).pipe(
					Stream.map(() => ArchivedSessionsPageMessage.PressedEnter()),
				),
			),
	],
	view: (h, model) =>
		h.div.class('flex flex-col h-full').children(
			SessionTable(h, {
				props: {
					sessions: model.sessions,
					focusCursor: 'archived-session',
					isArchivedView: true,
					isDraftsView: false,
					hideTaskColumn: false,
					compactMode: false,
					controlsEditing: false,
					isShareLinkHidden: false,
					isArchiveActionHidden: false,
					isBypassActionHidden: false,
					showCreatedBy: false,
					stickyHeader: false,
				},
				onEmit: {
					RequestedChangeEditing: () => undefined,
					RequestedSaveTitle: () => undefined,
					ClickedRow: ({ sessionId }) => ArchivedSessionsPageMessage.ClickedSessionRow({ sessionId }),
					EnteredRow: ({ sessionId }) => ArchivedSessionsPageMessage.EnteredSessionRow({ sessionId }),
					LeftRow: () => undefined,
					RequestedOpenArchiveDialog: () => undefined,
					RequestedOpenBypassDialog: () => undefined,
					RequestedCreateSession: () => ArchivedSessionsPageMessage.RequestedCreateSessionTable(),
					RequestedOpenCommandPalette: () => undefined,
					RequestedNavigateToSessions: () => ArchivedSessionsPageMessage.RequestedNavigateToSessionsTable(),
				},
			}),
		),
})

// The minimalist layout keeps its archive in settings: it is sent on to `/settings/archived` (replacing the entry), and the standard layout draws the archived sessions page.
export const ArchivedSessionsRoute = Html.component({
	name: 'ArchivedSessionsRoute',
	props: Schema.Struct({}),
	// `null` until the layout setting is known, so the page does not mount for a frame in the minimalist layout.
	model: Schema.Struct({ minimalist: Schema.NullOr(Schema.Boolean) }),
	message: ArchivedSessionsRouteMessage,
}).make({
	init: () => ({ minimalist: null }),
	update: {
		ChangedMinimalistLayout: ($, { minimalist }) =>
			minimalist && $.model.minimalist !== true
				? $.evolve({ minimalist }).run(RedirectToArchivedSettings.make({}))
				: $.evolve({ minimalist }),
	},
	subscriptions: () => [
		Subscription.make(
			'minimalist',
			minimalistLayoutStream().pipe(
				Stream.map((minimalist) => ArchivedSessionsRouteMessage.ChangedMinimalistLayout({ minimalist })),
			),
		),
	],
	view: (h, { minimalist }) => (minimalist === false ? ArchivedSessionsPage(h, { props: {} }) : h.text('')),
})
