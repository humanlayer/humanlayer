import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { DateTime, Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { SessionTable } from '@/components/session-table/SessionTable.ui'
import type { TableSession } from '@/components/session-table/types'

import {
	SessionTableHotkeyAction,
	sessionTableHotkeyState,
	sessionTableHotkeyStream,
} from './hooks/use-session-table-hotkeys.ui'

// Mock data
const MOCK_SESSIONS: TableSession[] = [
	{
		id: '1',
		title: 'Implement authentication flow',
		status: 'running',
		workingDirectory: '/Users/dev/projects/myapp',
		model: 'claude-sonnet-5',
		createdAt: new Date(Date.now() - 1000 * 60 * 30).toISOString(), // 30 min ago
		lastActivityAt: new Date(Date.now() - 1000 * 60 * 5).toISOString(), // 5 min ago
		dangerouslySkipPermissions: false,
		autoAcceptEdits: false,
		isUnread: true,
	},
	{
		id: '2',
		title: 'Fix database connection pooling',
		status: 'needs_approval',
		workingDirectory: '/Users/dev/projects/myapp/backend',
		model: 'claude-sonnet-5',
		createdAt: new Date(Date.now() - 1000 * 60 * 60 * 2).toISOString(), // 2 hours ago
		lastActivityAt: new Date(Date.now() - 1000 * 60 * 15).toISOString(), // 15 min ago
		dangerouslySkipPermissions: true,
		autoAcceptEdits: false,
		isUnread: true,
	},
	{
		id: '3',
		title: 'Refactor component library',
		status: 'ready_for_input',
		workingDirectory: '/Users/dev/projects/ui-kit',
		model: 'claude-sonnet-5',
		createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24).toISOString(), // 1 day ago
		lastActivityAt: new Date(Date.now() - 1000 * 60 * 60 * 12).toISOString(), // 12 hours ago
		autoAcceptEdits: true,
	},
	{
		id: '4',
		summary: 'Debug performance issues in dashboard',
		status: 'ready_for_launch',
		workingDirectory: '/Users/dev/projects/dashboard',
		model: 'claude-opus-4-20250514',
		createdAt: new Date(Date.now() - 1000 * 60 * 60 * 48).toISOString(), // 2 days ago
		lastActivityAt: new Date(Date.now() - 1000 * 60 * 60 * 24).toISOString(), // 1 day ago
	},
	{
		id: '5',
		title: 'Write unit tests for API',
		status: 'failed',
		workingDirectory: '/Users/dev/projects/api',
		model: 'claude-sonnet-5',
		createdAt: new Date(Date.now() - 1000 * 60 * 60 * 72).toISOString(), // 3 days ago
		lastActivityAt: new Date(Date.now() - 1000 * 60 * 60 * 48).toISOString(), // 2 days ago
	},
]

const MOCK_DRAFTS: TableSession[] = [
	{
		id: 'd1',
		query: 'Help me implement a caching layer',
		status: 'draft',
		workingDirectory: '/Users/dev/projects/cache',
		createdAt: new Date(Date.now() - 1000 * 60 * 10).toISOString(),
		lastActivityAt: new Date(Date.now() - 1000 * 60 * 10).toISOString(),
		isDraft: true,
	},
	{
		id: 'd2',
		query: 'Review security vulnerabilities',
		status: 'draft',
		workingDirectory: '/Users/dev/projects/security',
		createdAt: new Date(Date.now() - 1000 * 60 * 5).toISOString(),
		lastActivityAt: new Date(Date.now() - 1000 * 60 * 5).toISOString(),
		isDraft: true,
	},
]

const MOCK_ARCHIVED: TableSession[] = [
	{
		id: 'a1',
		title: 'Old migration script',
		status: 'ready_for_input',
		workingDirectory: '/Users/dev/projects/legacy',
		model: 'claude-sonnet-5',
		createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 30).toISOString(), // 30 days ago
		lastActivityAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 25).toISOString(),
		archived: true,
	},
]

const HOTKEY_SCOPE = 'session-table-demo'

export const SessionTableWrapperProps = Schema.Struct({
	// Left out, the wrapper starts from the mock list its view calls for. `[]` starts empty.
	initialSessions: Schema.optional(opaque<TableSession[]>()),
	isArchivedView: Schema.Boolean,
	isDraftsView: Schema.Boolean,
})

const SessionTableWrapperMessage = UiSchema.TaggedEnum({
	PressedFocusNext: {},
	PressedFocusPrevious: {},
	PressedActivateFocused: {},
	PressedStartEditFocused: {},
	PressedArchiveFocused: {},
	PressedArchiveLast: {},
	PressedBypassFocused: {},
	FocusedSession: { sessionId: Schema.String },
	ActivatedSession: { sessionId: Schema.String },
	ChangedEditing: { sessionId: Schema.NullOr(Schema.String) },
	SavedTitle: { sessionId: Schema.String, title: Schema.String },
	RequestedCreateSession: {},
	CreatedSession: { session: opaque<TableSession>() },
	RequestedOpenCommandPalette: {},
	RequestedNavigateToSessions: {},
})

const ShowToast = Command.make(
	'app/storybook/ShowSessionTableToast',
	{ args: { kind: Schema.Literals(['info', 'success']), message: Schema.String } },
	({ kind, message }) =>
		Effect.sync(() => {
			if (kind === 'info') {
				toast.info(message)
			} else {
				toast.success(message)
			}
		}).pipe(Effect.as(Component.noop)),
)

const CreateSession = Command.make('app/storybook/CreateSession', {}, () =>
	Effect.gen(function* () {
		const created = yield* DateTime.now
		const nowMs = DateTime.toEpochMillis(created)
		const now = DateTime.formatIso(created)
		const session: TableSession = {
			id: `new-${nowMs}`,
			title: 'New Session',
			status: 'draft',
			workingDirectory: '/Users/dev/projects/new',
			createdAt: now,
			lastActivityAt: now,
			isDraft: true,
		}
		yield* Effect.sync(() => {
			toast.success('Created new session')
		})
		return SessionTableWrapperMessage.CreatedSession({ session })
	}),
)

const labelOf = (session: TableSession) => session.title || session.summary || session.id

type WrapperProps = typeof SessionTableWrapperProps.Type

const defaultSessionsOf = (props: WrapperProps): TableSession[] => {
	if (props.isDraftsView) {
		return MOCK_DRAFTS
	}
	return props.isArchivedView ? MOCK_ARCHIVED : MOCK_SESSIONS
}

// `handleArchiveOrDiscard`: drops the session, and moves the focus off it from the list as it was.
const archiveOrDiscard = (
	model: { readonly sessions: TableSession[]; readonly focusedSessionId: string | null },
	session: TableSession,
) => {
	const isDraft = session.isDraft || session.status === 'draft'
	const message = isDraft ? `Discarded draft: ${session.query || session.id}` : `Archived: ${labelOf(session)}`
	const index = model.sessions.findIndex((candidate) => candidate.id === session.id)
	const nextSession = model.sessions[index + 1] || model.sessions[index - 1]
	return {
		sessions: model.sessions.filter((candidate) => candidate.id !== session.id),
		focusedSessionId: model.focusedSessionId === session.id ? (nextSession?.id ?? null) : model.focusedSessionId,
		message,
	}
}

// The status bar, the hotkey hints and the table over mock sessions, with the hotkeys the app's tables have.
// React wrapped it in a `HotkeysProvider` whose scope `session-table-demo` is the only one active: the React adapter
// keeps that provider and publishes its scopes for the hotkey Subscription.
//
// Draw it as `SessionTableWrapper(h, { props: { initialSessions?, isArchivedView, isDraftsView } })`.
export const SessionTableWrapper = Html.component({
	name: 'SessionTableWrapper',
	props: SessionTableWrapperProps,
	model: Schema.Struct({
		sessions: opaque<TableSession[]>(),
		focusedSessionId: Schema.NullOr(Schema.String),
		editingSessionId: Schema.NullOr(Schema.String),
	}),
	message: SessionTableWrapperMessage,
}).make({
	init: ({ props }) => {
		const sessions = props.initialSessions ?? defaultSessionsOf(props)
		return { sessions, focusedSessionId: sessions[0]?.id ?? null, editingSessionId: null }
	},
	update: {
		PressedFocusNext: ($) => {
			const { sessions, focusedSessionId } = $.model
			if (!focusedSessionId) {
				return $.evolve({ focusedSessionId: sessions[0]?.id ?? null })
			}
			const index = sessions.findIndex((session) => session.id === focusedSessionId)
			const next = sessions[index + 1]
			return index < sessions.length - 1 && next ? $.evolve({ focusedSessionId: next.id }) : $.model
		},
		PressedFocusPrevious: ($) => {
			const { sessions, focusedSessionId } = $.model
			if (!focusedSessionId) {
				return $.evolve({ focusedSessionId: sessions[sessions.length - 1]?.id ?? null })
			}
			const index = sessions.findIndex((session) => session.id === focusedSessionId)
			const previous = sessions[index - 1]
			return index > 0 && previous ? $.evolve({ focusedSessionId: previous.id }) : $.model
		},
		PressedActivateFocused: ($) => {
			const { focusedSession } = sessionTableHotkeyState($.model)
			return focusedSession
				? $.run(ShowToast.make({ kind: 'info', message: `Activated session: ${labelOf(focusedSession)}` }))
				: $.model
		},
		PressedStartEditFocused: ($) => {
			const { focusedSession } = sessionTableHotkeyState($.model)
			return focusedSession ? $.evolve({ editingSessionId: focusedSession.id }) : $.model
		},
		PressedArchiveFocused: ($) => {
			const { focusedSession } = sessionTableHotkeyState($.model)
			if (!focusedSession) {
				return $.model
			}
			const { message, ...next } = archiveOrDiscard($.model, focusedSession)
			return $.evolve(next).run(ShowToast.make({ kind: 'success', message }))
		},
		PressedArchiveLast: ($) => {
			const { lastSession } = sessionTableHotkeyState($.model)
			if (!lastSession) {
				return $.model
			}
			const { message, ...next } = archiveOrDiscard($.model, lastSession)
			return $.evolve(next).run(ShowToast.make({ kind: 'success', message }))
		},
		PressedBypassFocused: ($) => {
			const { sessions, focusedSessionId } = $.model
			if (!focusedSessionId) {
				return $.model
			}
			return $.evolve({
				sessions: sessions.map((session) =>
					session.id === focusedSessionId
						? { ...session, dangerouslySkipPermissions: !session.dangerouslySkipPermissions }
						: session,
				),
			}).run(ShowToast.make({ kind: 'info', message: 'Toggled permissions bypass' }))
		},
		FocusedSession: ($, { sessionId }) => $.evolve({ focusedSessionId: sessionId }),
		ActivatedSession: ($, { sessionId }) => {
			const session = $.model.sessions.find((candidate) => candidate.id === sessionId)
			return session
				? $.run(ShowToast.make({ kind: 'info', message: `Activated session: ${labelOf(session)}` }))
				: $.model
		},
		ChangedEditing: ($, { sessionId }) => $.evolve({ editingSessionId: sessionId }),
		SavedTitle: ($, { sessionId, title }) =>
			$.evolve({
				sessions: $.model.sessions.map((session) =>
					session.id === sessionId ? { ...session, title } : session,
				),
				editingSessionId: null,
			}).run(ShowToast.make({ kind: 'success', message: `Updated title to: ${title}` })),
		RequestedCreateSession: ($) => $.run(CreateSession.make({})),
		CreatedSession: ($, { session }) =>
			$.evolve({ sessions: [session, ...$.model.sessions], focusedSessionId: session.id }),
		RequestedOpenCommandPalette: ($) =>
			$.run(ShowToast.make({ kind: 'info', message: 'Command palette would open' })),
		RequestedNavigateToSessions: ($) =>
			$.run(ShowToast.make({ kind: 'info', message: 'Would navigate to sessions' })),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'hotkeys',
			[model.editingSessionId !== null, model.focusedSessionId !== null],
			([isEditing, hasFocus]) =>
				sessionTableHotkeyStream({ scope: HOTKEY_SCOPE, isEditing, hasFocus }).pipe(
					Stream.map(
						SessionTableHotkeyAction.$match({
							FocusNext: () => SessionTableWrapperMessage.PressedFocusNext(),
							FocusPrevious: () => SessionTableWrapperMessage.PressedFocusPrevious(),
							ActivateFocused: () => SessionTableWrapperMessage.PressedActivateFocused(),
							StartEditFocused: () => SessionTableWrapperMessage.PressedStartEditFocused(),
							ArchiveFocused: () => SessionTableWrapperMessage.PressedArchiveFocused(),
							ArchiveLast: () => SessionTableWrapperMessage.PressedArchiveLast(),
							BypassFocused: () => SessionTableWrapperMessage.PressedBypassFocused(),
						}),
					),
				),
		),
	],
	view: (h, model) =>
		h.div.class('flex flex-col h-full').children(
			h.div
				.class('flex items-center gap-4 p-2 text-xs text-muted-foreground border-b')
				.children(
					h.span.children('Focused: ', h.code.class('font-mono').children(model.focusedSessionId || 'none')),
					h.span.children('Editing: ', h.code.class('font-mono').children(model.editingSessionId || 'none')),
				),
			h.div
				.class('flex flex-wrap gap-2 p-2 text-xs border-b')
				.children(
					h.kbd.class('px-1.5 py-0.5 border rounded').children('j/k'),
					' Navigate',
					h.kbd.class('px-1.5 py-0.5 border rounded').children('Enter'),
					' Activate',
					h.kbd.class('px-1.5 py-0.5 border rounded').children('Shift+r'),
					' Rename',
					h.kbd.class('px-1.5 py-0.5 border rounded').children('e'),
					' Archive',
					h.kbd.class('px-1.5 py-0.5 border rounded').children('Alt+y'),
					' Bypass perms',
				),
			h.div.class('flex-1 overflow-auto').children(
				SessionTable(h, {
					props: {
						sessions: model.sessions,
						focusedSessionId: model.focusedSessionId,
						isArchivedView: h.props.isArchivedView,
						isDraftsView: h.props.isDraftsView,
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
							SessionTableWrapperMessage.ChangedEditing({ sessionId }),
						RequestedSaveTitle: ({ sessionId, title }) =>
							SessionTableWrapperMessage.SavedTitle({ sessionId, title }),
						ClickedRow: ({ sessionId }) => SessionTableWrapperMessage.ActivatedSession({ sessionId }),
						EnteredRow: ({ sessionId }) => SessionTableWrapperMessage.FocusedSession({ sessionId }),
						LeftRow: () => undefined,
						RequestedOpenArchiveDialog: () => undefined,
						RequestedOpenBypassDialog: () => undefined,
						RequestedCreateSession: () => SessionTableWrapperMessage.RequestedCreateSession(),
						RequestedOpenCommandPalette: () => SessionTableWrapperMessage.RequestedOpenCommandPalette(),
						RequestedNavigateToSessions: () => SessionTableWrapperMessage.RequestedNavigateToSessions(),
					},
				}),
			),
		),
})
