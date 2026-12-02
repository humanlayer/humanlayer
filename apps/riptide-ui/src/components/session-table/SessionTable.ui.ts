import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@humanlayer/ui/components/table.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'

import { useFocusStore } from '@/hooks/stores/focusStore'
import type { OrgMember } from '@/hooks/useOrgMembers.ui'

import { cn } from '../../lib/utils'
import { ArchivedSessionsEmptyState } from './ArchivedSessionsEmptyState.ui'
import { SessionsEmptyState } from './SessionsEmptyState.ui'
import { SessionTableRow } from './SessionTableRow.ui'
import { getSessionStatusClass, getSessionStatusDisplay, type TableSession } from './types'
import { WiredSessionTableRow, WiredSessionTableRowProps } from './WiredSessionTableRow.ui'

const SessionFocusCursorSchema = WiredSessionTableRowProps.fields.focusCursor

// `onFocusSession`, `onBlurSession`, `onActivateSession`, `onActivateDraft`, `onSaveTitle`, `onOpenArchiveDialog`,
// `onOpenBypassDialog`, `onEditingChange`, `onCreateSession`, `onOpenCommandPalette` and `onNavigateToSessions`.
// Events carry the session's id: the caller looks the `TableSession` up in the list it passed. `ClickedRow` is the
// row click for both `onActivateSession` and `onActivateDraft`: the caller picks by the session's status.
export const SessionTableEvents = UiSchema.TaggedEnum({
	RequestedChangeEditing: { sessionId: Schema.NullOr(Schema.String) },
	RequestedSaveTitle: { sessionId: Schema.String, title: Schema.String },
	ClickedRow: { sessionId: Schema.String },
	EnteredRow: { sessionId: Schema.String },
	LeftRow: {},
	RequestedOpenArchiveDialog: { sessionId: Schema.String },
	RequestedOpenBypassDialog: { sessionId: Schema.String },
	RequestedCreateSession: {},
	RequestedOpenCommandPalette: {},
	RequestedNavigateToSessions: {},
})

export const SessionTableProps = Schema.Struct({
	sessions: opaque<TableSession[]>(),
	// Controlled focus for provider-free demos; left out, the rows follow the focus store.
	focusedSessionId: Schema.optional(Schema.NullOr(Schema.String)),
	focusCursor: Schema.optional(SessionFocusCursorSchema),
	isArchivedView: Schema.Boolean,
	isDraftsView: Schema.Boolean,
	hideTaskColumn: Schema.Boolean,
	compactMode: Schema.Boolean,
	// `editingSessionId` of the React table: given (even as null), the caller owns which row is edited.
	editingSessionId: Schema.optional(Schema.NullOr(Schema.String)),
	// True when the caller passed `onEditingChange`: edits are then requested from it, not kept here.
	controlsEditing: Schema.Boolean,
	isShareLinkHidden: Schema.Boolean,
	isArchiveActionHidden: Schema.Boolean,
	isBypassActionHidden: Schema.Boolean,
	showCreatedBy: Schema.Boolean,
	orgMembers: Schema.optional(opaque<Map<string, OrgMember>>()),
	className: Schema.optional(Schema.String),
	stickyHeader: Schema.Boolean,
})

export const SessionTableMessage = UiSchema.TaggedEnum({
	UpdatedRowEditValue: { value: Schema.String },
	RequestedSaveRowEdit: {},
	RequestedCancelRowEdit: {},
	RequestedStartRowEdit: { sessionId: Schema.String },
	ClickedRow: { sessionId: Schema.String },
	EnteredRow: { sessionId: Schema.String },
	LeftRow: {},
	RequestedOpenRowArchiveDialog: { sessionId: Schema.String },
	RequestedOpenRowBypassDialog: { sessionId: Schema.String },
	RequestedCreateSessionEmptyState: {},
	RequestedOpenCommandPaletteEmptyState: {},
	RequestedNavigateBackEmptyState: {},
})

const scrollRowIntoView = (root: HTMLElement, sessionId: string) => {
	const row = Array.from(root.querySelectorAll<HTMLElement>('[data-session-id]')).find(
		(candidate) => candidate.dataset.sessionId === sessionId,
	)
	row?.scrollIntoView({ behavior: 'auto', block: 'nearest' })
}

// Scrolls the focused row into view. `storeCursor` is set for a store-backed table, which follows the focus store
// imperatively so cursor movement never renders the table (the React effect was mount-scoped, as the mode is fixed
// for the life of the table); a controlled demo scrolls from its `focusedSessionId` whenever that changes.
const KeepFocusedRowVisible = Mount.makeStream(
	'KeepFocusedRowVisible',
	{ args: { focusedSessionId: Schema.NullOr(Schema.String), storeCursor: Schema.NullOr(SessionFocusCursorSchema) } },
	(node: HTMLElement, args, changes) =>
		Stream.callback<Component.Noop>(
			Effect.fnUntraced(function* () {
				const cursor = args.storeCursor
				if (cursor !== null) {
					yield* Effect.acquireRelease(
						Effect.sync(() =>
							useFocusStore.subscribe((state, previousState) => {
								const nextId =
									cursor === 'archived-session'
										? state.focusedArchivedSessionId
										: state.focusedSessionId
								const previousId =
									cursor === 'archived-session'
										? previousState.focusedArchivedSessionId
										: previousState.focusedSessionId
								if (state.focusSource !== 'keyboard' || !nextId || nextId === previousId) {
									return
								}
								scrollRowIntoView(node, nextId)
							}),
						),
						(stop) => Effect.sync(stop),
					)
				}
				yield* Stream.runForEach(changes, ({ focusedSessionId, storeCursor }) =>
					Effect.sync(() => {
						if (storeCursor === null && focusedSessionId) {
							scrollRowIntoView(node, focusedSessionId)
						}
					}),
				).pipe(Effect.forkScoped)
			}),
		),
)

const SessionTableModel = Schema.Struct({
	// `internalEditingSessionId`: the row being edited when the caller does not own that.
	internalEditingSessionId: Schema.NullOr(Schema.String),
	// `editValue`, once typed or started from a row: the text of the edit field for that session. Until then an
	// edit begun from outside (`editingSessionId` changed) shows the session's title, which React copied in during render.
	draft: Schema.NullOr(Schema.Struct({ sessionId: Schema.String, value: Schema.String })),
})

const SessionTableDef = Html.component({
	name: 'SessionTable',
	props: SessionTableProps,
	model: SessionTableModel,
	message: SessionTableMessage,
	events: SessionTableEvents,
})

type TableProps = typeof SessionTableProps.Type
type TableModel = typeof SessionTableModel.Type

const titleOf = (session: TableSession | undefined) => session?.title || session?.summary || ''

const editingIdOf = (props: TableProps, model: TableModel) =>
	props.editingSessionId !== undefined ? props.editingSessionId : model.internalEditingSessionId

const editValueOf = (props: TableProps, model: TableModel) => {
	const editingId = editingIdOf(props, model)
	if (editingId === null) {
		return ''
	}
	return model.draft?.sessionId === editingId
		? model.draft.value
		: titleOf(props.sessions.find((session) => session.id === editingId))
}

const setEditing = <S extends { evolve: (fields: { internalEditingSessionId: string | null }) => S }>(
	step: S,
	props: TableProps,
	sessionId: string | null,
) => (props.controlsEditing ? step : step.evolve({ internalEditingSessionId: sessionId }))

const startEdit = SessionTableDef.update('RequestedStartRowEdit', ($, { sessionId }) => {
	const draft = { sessionId, value: titleOf($.props.sessions.find((session) => session.id === sessionId)) }
	const started = setEditing($.evolve({ draft }), $.props, sessionId)
	return $.props.controlsEditing ? started.emit(SessionTableEvents.RequestedChangeEditing({ sessionId })) : started
})

const endEdit = SessionTableDef.update(($) => {
	const ended = setEditing($.evolve({ draft: null }), $.props, null)
	return $.props.controlsEditing ? ended.emit(SessionTableEvents.RequestedChangeEditing({ sessionId: null })) : ended
})

export const SessionTable = SessionTableDef.make({
	init: () => ({ internalEditingSessionId: null, draft: null }),
	update: {
		UpdatedRowEditValue: ($, { value }) => {
			const sessionId = editingIdOf($.props, $.model)
			return sessionId === null ? $.model : $.evolve({ draft: { sessionId, value } })
		},
		RequestedSaveRowEdit: ($) => {
			const sessionId = editingIdOf($.props, $.model)
			if (sessionId === null) {
				return $.model
			}
			const ended = setEditing($.evolve({ draft: null }), $.props, null).emit(
				SessionTableEvents.RequestedSaveTitle({ sessionId, title: editValueOf($.props, $.model) }),
			)
			return $.props.controlsEditing
				? ended.emit(SessionTableEvents.RequestedChangeEditing({ sessionId: null }))
				: ended
		},
		RequestedCancelRowEdit: endEdit,
		RequestedStartRowEdit: startEdit,
		ClickedRow: ($, { sessionId }) => $.emit(SessionTableEvents.ClickedRow({ sessionId })),
		EnteredRow: ($, { sessionId }) => $.emit(SessionTableEvents.EnteredRow({ sessionId })),
		LeftRow: ($) => $.emit(SessionTableEvents.LeftRow()),
		RequestedOpenRowArchiveDialog: ($, { sessionId }) =>
			$.emit(SessionTableEvents.RequestedOpenArchiveDialog({ sessionId })),
		RequestedOpenRowBypassDialog: ($, { sessionId }) =>
			$.emit(SessionTableEvents.RequestedOpenBypassDialog({ sessionId })),
		RequestedCreateSessionEmptyState: ($) => $.emit(SessionTableEvents.RequestedCreateSession()),
		RequestedOpenCommandPaletteEmptyState: ($) => $.emit(SessionTableEvents.RequestedOpenCommandPalette()),
		RequestedNavigateBackEmptyState: ($) => $.emit(SessionTableEvents.RequestedNavigateToSessions()),
	},
	view: (h, model) => {
		const props: TableProps = h.props
		const { sessions, isArchivedView, isDraftsView, hideTaskColumn, compactMode, showCreatedBy } = props
		const isStoreBacked = props.focusedSessionId === undefined
		const editingSessionId = editingIdOf(props, model)
		const editValue = editValueOf(props, model)

		if (sessions.length === 0) {
			if (isArchivedView) {
				return ArchivedSessionsEmptyState(h, {
					onEmit: {
						RequestedNavigateBack: () => SessionTableMessage.RequestedNavigateBackEmptyState(),
					},
				})
			}
			if (isDraftsView) {
				return h.text('')
			}
			return SessionsEmptyState(h, {
				onEmit: {
					RequestedCreateSession: () => SessionTableMessage.RequestedCreateSessionEmptyState(),
					RequestedOpenCommandPalette: () => SessionTableMessage.RequestedOpenCommandPaletteEmptyState(),
				},
			})
		}

		const rowEvents = (session: TableSession) => ({
			UpdatedEditValue: ({ value }: { readonly value: string }) =>
				SessionTableMessage.UpdatedRowEditValue({ value }),
			RequestedSaveEdit: () => SessionTableMessage.RequestedSaveRowEdit(),
			RequestedCancelEdit: () => SessionTableMessage.RequestedCancelRowEdit(),
			RequestedStartEdit: () => SessionTableMessage.RequestedStartRowEdit({ sessionId: session.id }),
			ClickedRow: () => SessionTableMessage.ClickedRow({ sessionId: session.id }),
			EnteredRow: () => SessionTableMessage.EnteredRow({ sessionId: session.id }),
			LeftRow: () => SessionTableMessage.LeftRow(),
			RequestedOpenArchiveDialog: () =>
				SessionTableMessage.RequestedOpenRowArchiveDialog({ sessionId: session.id }),
			RequestedOpenBypassDialog: () =>
				SessionTableMessage.RequestedOpenRowBypassDialog({ sessionId: session.id }),
		})

		const rowProps = (session: TableSession) => {
			const isEditing = editingSessionId === session.id
			return {
				session,
				isDraftsView,
				hideTaskColumn,
				showCreatedBy,
				compactMode,
				orgMembers: props.orgMembers,
				hideActionMenu: isArchivedView,
				isShareLinkHidden: props.isShareLinkHidden,
				isEditing,
				editValue: isEditing ? editValue : '',
				isArchiveActionHidden: props.isArchiveActionHidden,
				isBypassActionHidden: props.isBypassActionHidden,
			}
		}

		const statusSlot = (session: TableSession) =>
			h.span.class(getSessionStatusClass(session.status)).children(getSessionStatusDisplay(session.status))

		return h.div
			.class(cn('h-full flex flex-col', props.className))
			.onMount(
				KeepFocusedRowVisible({
					focusedSessionId: props.focusedSessionId ?? null,
					storeCursor: isStoreBacked ? (props.focusCursor ?? 'session') : null,
				}),
			)
			.children(
				h.div.class('flex-1 min-h-0 overflow-auto').children(
					Table(h).children(
						TableHeader(h, { class: props.stickyHeader ? 'sticky top-0 bg-background z-10' : '' }).children(
							TableRow(h).children(
								!isDraftsView && TableHead(h, { class: 'pl-16' }).children('Status'),
								TableHead(h, { class: isDraftsView ? 'pl-16' : '' }).children('Title'),
								!isDraftsView && TableHead(h).children('Labels'),
								!hideTaskColumn && TableHead(h).children('Task'),
								showCreatedBy && TableHead(h).children('Created By'),
								!compactMode && TableHead(h).children('Working Directory'),
								!compactMode && TableHead(h).children('Updated'),
								!isArchivedView && TableHead(h, { class: 'w-[40px]' }),
							),
						),
						TableBody(h).children(
							sessions.map((session) =>
								isStoreBacked
									? WiredSessionTableRow(h, {
											key: session.id,
											props: {
												...rowProps(session),
												focusCursor: props.focusCursor ?? 'session',
											},
											onEmit: rowEvents(session),
											slots: { status: statusSlot(session) },
										})
									: SessionTableRow(h, {
											key: session.id,
											props: {
												...rowProps(session),
												isFocused: props.focusedSessionId === session.id,
											},
											onEmit: rowEvents(session),
											slots: { status: statusSlot(session) },
										}),
							),
						),
					),
				),
			)
	},
})
