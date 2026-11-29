import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@humanlayer/ui/components/table.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import { getSessionStatusClass, getSessionStatusDisplay, type TableSession } from '../types'
import { WiredSessionTableRow } from '../WiredSessionTableRow.ui'

const PairMessage = UiSchema.TaggedEnum({ Happened: {} })

// The wired row inside the table the app draws it in, with the default status renderer as the `status` slot.
export const WiredSessionTableRowPairDemo = Html.component({
	name: 'WiredSessionTableRowPairDemo',
	props: Schema.Struct({
		sessions: opaque<TableSession[]>(),
		focusCursor: Schema.Literals(['session', 'archived-session']),
	}),
	model: Schema.Struct({}),
	message: PairMessage,
}).make({
	init: () => ({}),
	update: { Happened: ($) => $.model },
	view: (h) => {
		const { sessions, focusCursor } = h.props
		const never = () => undefined
		return Table(h).children(
			TableHeader(h).children(
				TableRow(h).children(
					TableHead(h, { class: 'pl-16' }).children('Status'),
					TableHead(h).children('Title'),
					TableHead(h).children('Labels'),
					TableHead(h).children('Task'),
					TableHead(h).children('Working Directory'),
					TableHead(h).children('Updated'),
					TableHead(h, { class: 'w-[40px]' }),
				),
			),
			TableBody(h).children(
				sessions.map((session) =>
					WiredSessionTableRow(h, {
						key: session.id,
						props: {
							session,
							focusCursor,
							isDraftsView: false,
							hideTaskColumn: false,
							showCreatedBy: false,
							compactMode: false,
							hideActionMenu: false,
							isShareLinkHidden: false,
							isArchiveActionHidden: false,
							isBypassActionHidden: false,
							isEditing: false,
							editValue: '',
						},
						onEmit: {
							UpdatedEditValue: never,
							RequestedSaveEdit: never,
							RequestedCancelEdit: never,
							RequestedStartEdit: never,
							ClickedRow: never,
							EnteredRow: never,
							LeftRow: never,
							RequestedOpenArchiveDialog: never,
							RequestedOpenBypassDialog: never,
						},
						slots: {
							status: h.span
								.class(getSessionStatusClass(session.status))
								.children(getSessionStatusDisplay(session.status)),
						},
					}),
				),
			),
		)
	},
})
