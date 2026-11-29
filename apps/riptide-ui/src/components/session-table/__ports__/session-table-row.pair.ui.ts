import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@humanlayer/ui/components/table.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import type { OrgMember } from '@/hooks/useOrgMembers'

import { SessionTableRow } from '../SessionTableRow.ui'
import { getSessionStatusClass, getSessionStatusDisplay, type TableSession } from '../types'

const PairMessage = UiSchema.TaggedEnum({ Happened: {} })

// The row inside the table the app draws it in, with the default status renderer as the `status` slot.
export const SessionTableRowPairDemo = Html.component({
	name: 'SessionTableRowPairDemo',
	props: Schema.Struct({
		session: opaque<TableSession>(),
		isFocused: Schema.Boolean,
		isDraftsView: Schema.Boolean,
		hideTaskColumn: Schema.Boolean,
		showCreatedBy: Schema.Boolean,
		compactMode: Schema.Boolean,
		orgMembers: Schema.optional(opaque<Map<string, OrgMember>>()),
		hideActionMenu: Schema.Boolean,
		isShareLinkHidden: Schema.Boolean,
		isArchiveActionHidden: Schema.Boolean,
		isBypassActionHidden: Schema.Boolean,
		isEditing: Schema.Boolean,
		editValue: Schema.String,
	}),
	model: Schema.Struct({}),
	message: PairMessage,
}).make({
	init: () => ({}),
	update: { Happened: ($) => $.model },
	view: (h) => {
		const props = h.props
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
				SessionTableRow(h, {
					props,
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
							.class(getSessionStatusClass(props.session.status))
							.children(getSessionStatusDisplay(props.session.status)),
					},
				}),
			),
		)
	},
})
