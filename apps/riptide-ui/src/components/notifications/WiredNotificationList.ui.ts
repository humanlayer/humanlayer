import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { NotificationEmptyState, NotificationPanel } from '@humanlayer/ui/components/notifications/NotificationPanel.ui'
import { NotificationRow } from '@humanlayer/ui/components/notifications/NotificationRow.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Clock, Effect, Schema, Stream } from 'effect'

import {
	HorizontalTabsProvider,
	HorizontalTabsProviderMessage,
} from '@/components/horizontal-tabs/HorizontalTabsProvider.ui'
import { notificationRowView } from '@/components/notifications/notification-row-view'
import { type AppHotkeyOptions, appHotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { useNotificationInboxStore } from '@/hooks/stores/notificationInboxStore'
import { horizontalTabDestinationOf, openNotification } from '@/hooks/useOpenNotification.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { hotkeysCatalog } from '@/hotkeysCatalog'
import type { NotificationRow as Row } from '@/lib/notifications/notification-row'

// Rows are role="option", which the hotkey matcher ignores unless it is listed as a form tag.
const LIST_HOTKEY_OPTIONS: AppHotkeyOptions = {
	scopes: [HOTKEY_SCOPES.NOTIFICATION_BELL],
	enableOnFormTags: ['option'],
	preventDefault: true,
}

const WiredNotificationListMessage = UiSchema.TaggedEnum({
	ChangedOrgMembers: { members: opaque<OrgMembersState>() },
	PressedMoveDown: {},
	PressedMoveUp: {},
	PressedOpenFocused: {},
	PressedDismiss: {},
	HoveredRow: { key: Schema.String },
	ClickedRow: { key: Schema.String },
})

const ScrollRowIntoView = Command.make(
	'app/notifications/ScrollRowIntoView',
	{ args: { id: Schema.String } },
	({ id }) =>
		Effect.sync(() => {
			document.getElementById(id)?.scrollIntoView({ block: 'nearest' })
		}).pipe(Effect.as(Component.noop)),
)

// `openedInTab`: the horizontal tabs took the destination (the provider got the request), so only the inbox bookkeeping is left.
const OpenNotification = Command.make(
	'app/notifications/OpenNotification',
	{ args: { row: opaque<Row>(), openedInTab: Schema.Boolean } },
	({ row, openedInTab }) =>
		(openedInTab ? openNotification(row, () => Effect.void) : openNotification(row)).pipe(
			Effect.as(Component.noop),
		),
)

const MarkNotificationSeen = Command.make(
	'app/notifications/MarkNotificationSeen',
	{ args: { key: Schema.String } },
	({ key }) =>
		Effect.gen(function* () {
			const now = yield* Clock.currentTimeMillis
			useNotificationInboxStore.getState().markSeen(key, now)
			return Component.noop
		}),
)

const rowElementId = (row: Row): string => `notification-${row.key}`

const focusedIndexOf = (rows: ReadonlyArray<Row>, focusedKey: string | null): number =>
	Math.max(
		0,
		rows.findIndex((row) => row.key === focusedKey),
	)

const neighbourRow = (rows: ReadonlyArray<Row>, focusedKey: string | null, offset: number): Row | undefined =>
	rows[Math.min(rows.length - 1, Math.max(0, focusedIndexOf(rows, focusedKey) + offset))]

const noMembers: OrgMembersState = { membersMap: new Map(), isLoading: true }

const WiredNotificationListDef = Html.component({
	name: 'WiredNotificationList',
	props: Schema.Struct({ rows: opaque<ReadonlyArray<Row>>() }),
	model: Schema.Struct({ focusedKey: Schema.NullOr(Schema.String), members: opaque<OrgMembersState>() }),
	message: WiredNotificationListMessage,
	reads: { tabs: { owner: HorizontalTabsProvider, optional: true } },
})

// The tab a row opens in where the horizontal tabs are available, as `useOpenNotification` decided; otherwise it navigates.
const tabDestinationFor = (isAvailable: boolean | undefined, row: Row) =>
	isAvailable === true ? horizontalTabDestinationOf(row) : undefined

// The notification inbox's list: j/k move the focus, Enter opens the focused row, e dismisses it. Draw it as
// `WiredNotificationList(h, { props: { rows } })` inside the bell's popover, under the `NOTIFICATION_BELL` hotkey scope.
export const WiredNotificationList = WiredNotificationListDef.make({
	init: () => ({ focusedKey: null, members: noMembers }),
	update: {
		ChangedOrgMembers: ($, { members }) => $.evolve({ members }),
		PressedMoveDown: ($) => {
			const next = neighbourRow($.props.rows, $.model.focusedKey, 1)
			return next
				? $.evolve({ focusedKey: next.key }).run(ScrollRowIntoView.make({ id: rowElementId(next) }))
				: $.model
		},
		PressedMoveUp: ($) => {
			const next = neighbourRow($.props.rows, $.model.focusedKey, -1)
			return next
				? $.evolve({ focusedKey: next.key }).run(ScrollRowIntoView.make({ id: rowElementId(next) }))
				: $.model
		},
		PressedOpenFocused: ($) => {
			const focusedRow = $.props.rows[focusedIndexOf($.props.rows, $.model.focusedKey)]
			if (!focusedRow) {
				return $.model
			}
			const destination = tabDestinationFor($.reads.tabs?.isAvailable, focusedRow)
			const step = $.run(OpenNotification.make({ row: focusedRow, openedInTab: destination !== undefined }))
			if (destination === undefined) {
				return step
			}
			return step.send(
				HorizontalTabsProvider,
				HorizontalTabsProviderMessage.RequestedOpenNotificationDestination({ destination }),
			)
		},
		PressedDismiss: ($) => {
			const { rows } = $.props
			const focusedIndex = focusedIndexOf(rows, $.model.focusedKey)
			const focusedRow = rows[focusedIndex]
			if (!focusedRow?.dismissible) {
				return $.model
			}
			const nextFocus = rows[focusedIndex + 1] ?? rows[focusedIndex - 1]
			return $.evolve({ focusedKey: nextFocus?.key ?? null }).run(
				MarkNotificationSeen.make({ key: focusedRow.key }),
			)
		},
		HoveredRow: ($, { key }) => $.evolve({ focusedKey: key }),
		ClickedRow: ($, { key }) => {
			const row = $.props.rows.find((candidate) => candidate.key === key)
			if (!row) {
				return $.model
			}
			const destination = tabDestinationFor($.reads.tabs?.isAvailable, row)
			const step = $.run(OpenNotification.make({ row: row, openedInTab: destination !== undefined }))
			if (destination === undefined) {
				return step
			}
			return step.send(
				HorizontalTabsProvider,
				HorizontalTabsProviderMessage.RequestedOpenNotificationDestination({ destination }),
			)
		},
	},
	subscriptions: () => [
		Subscription.make(
			'org-members',
			orgMembersStream().pipe(
				Stream.map((members) => WiredNotificationListMessage.ChangedOrgMembers({ members })),
			),
		),
		Subscription.make(
			'hotkey:move-down',
			appHotkeyStream(hotkeysCatalog.global.shortcuts.moveDown.reactHotkeys, LIST_HOTKEY_OPTIONS).pipe(
				Stream.map(() => WiredNotificationListMessage.PressedMoveDown()),
			),
		),
		Subscription.make(
			'hotkey:move-up',
			appHotkeyStream(hotkeysCatalog.global.shortcuts.moveUp.reactHotkeys, LIST_HOTKEY_OPTIONS).pipe(
				Stream.map(() => WiredNotificationListMessage.PressedMoveUp()),
			),
		),
		Subscription.make(
			'hotkey:open-focused',
			appHotkeyStream(hotkeysCatalog.global.shortcuts.openFocused.reactHotkeys, LIST_HOTKEY_OPTIONS).pipe(
				Stream.map(() => WiredNotificationListMessage.PressedOpenFocused()),
			),
		),
		Subscription.make(
			'hotkey:dismiss',
			appHotkeyStream(hotkeysCatalog.notifications.shortcuts.dismiss.reactHotkeys, LIST_HOTKEY_OPTIONS).pipe(
				Stream.map(() => WiredNotificationListMessage.PressedDismiss()),
			),
		),
	],
	view: (h, model) => {
		const { rows } = h.props
		const focusedRow = rows[focusedIndexOf(rows, model.focusedKey)]
		return NotificationPanel(h, {
			count: rows.length,
			activeRowId: focusedRow ? rowElementId(focusedRow) : undefined,
			children: [
				rows.length === 0 ? NotificationEmptyState(h) : null,
				...rows.map((row) =>
					NotificationRow(h, {
						id: rowElementId(row),
						...notificationRowView(row, model.members.membersMap),
						focused: row === focusedRow,
						onSelect: WiredNotificationListMessage.ClickedRow({ key: row.key }),
						onHover: WiredNotificationListMessage.HoveredRow({ key: row.key }),
					}),
				),
			],
		})
	},
})
