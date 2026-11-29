import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Schema, Stream, Struct } from 'effect'

import { useFocusStore } from '@/hooks/stores/focusStore'

import { SessionTableRow, SessionTableRowEvents, SessionTableRowProps } from './SessionTableRow.ui'

const SessionFocusCursorSchema = Schema.Literals(['session', 'archived-session'])

type FocusKey = {
	readonly focusCursor: typeof SessionFocusCursorSchema.Type
	readonly session: { readonly id: string }
}

export const WiredSessionTableRowProps = Schema.Struct({
	...Struct.omit(SessionTableRowProps.fields, ['isFocused']),
	focusCursor: SessionFocusCursorSchema,
})

// Every event of the row passes through to the parent unchanged.
export const WiredSessionTableRowEvents = SessionTableRowEvents

export const WiredSessionTableRowMessage = UiSchema.TaggedEnum({
	ChangedFocus: { isFocused: Schema.Boolean },
	ReportedRowEvent: { event: SessionTableRowEvents },
})

const isFocusedIn = (state: ReturnType<typeof useFocusStore.getState>, props: FocusKey) =>
	props.focusCursor === 'archived-session'
		? state.focusedArchivedSessionId === props.session.id
		: state.focusedSessionId === props.session.id

// Store-backed row boundary so session cursor movement updates only the old and new rows. It takes the row's props
// without `isFocused`, plus `focusCursor`, and the row's `status` slot.
// Draw it as `WiredSessionTableRow(h, { key: session.id, props, onEmit: { ...the row's events }, slots: { status } })`.
export const WiredSessionTableRow = Html.component({
	name: 'WiredSessionTableRow',
	props: WiredSessionTableRowProps,
	model: Schema.Struct({ isFocused: Schema.Boolean }),
	message: WiredSessionTableRowMessage,
	events: WiredSessionTableRowEvents,
	slots: ['status'],
	restore: false,
}).make({
	init: ($) => ({ isFocused: isFocusedIn(useFocusStore.getState(), $.props) }),
	update: {
		ChangedFocus: ($, { isFocused }) => $.evolve({ isFocused }),
		ReportedRowEvent: ($, { event }) => $.emit(event),
	},
	subscriptions: ({ props }) => [
		Subscription.make('focus', [props.focusCursor, props.session.id], ([focusCursor, id]) =>
			zustandStream(useFocusStore, (state) => isFocusedIn(state, { focusCursor, session: { id } })).pipe(
				Stream.map((isFocused) => WiredSessionTableRowMessage.ChangedFocus({ isFocused })),
			),
		),
	],
	view: (h, model) => {
		const { focusCursor: _focusCursor, ...rowProps } = h.props
		const report = (event: typeof SessionTableRowEvents.Type) =>
			WiredSessionTableRowMessage.ReportedRowEvent({ event })
		return SessionTableRow(h, {
			props: { ...rowProps, isFocused: model.isFocused },
			onEmit: {
				UpdatedEditValue: (event) => report(SessionTableRowEvents.UpdatedEditValue(event)),
				RequestedSaveEdit: () => report(SessionTableRowEvents.RequestedSaveEdit()),
				RequestedCancelEdit: () => report(SessionTableRowEvents.RequestedCancelEdit()),
				RequestedStartEdit: () => report(SessionTableRowEvents.RequestedStartEdit()),
				ClickedRow: () => report(SessionTableRowEvents.ClickedRow()),
				EnteredRow: () => report(SessionTableRowEvents.EnteredRow()),
				LeftRow: () => report(SessionTableRowEvents.LeftRow()),
				RequestedOpenArchiveDialog: () => report(SessionTableRowEvents.RequestedOpenArchiveDialog()),
				RequestedOpenBypassDialog: () => report(SessionTableRowEvents.RequestedOpenBypassDialog()),
			},
			slots: { status: h.slots.status },
		})
	},
})
