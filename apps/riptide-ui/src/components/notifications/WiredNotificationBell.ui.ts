import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { NotificationBellButton } from '@humanlayer/ui/components/notifications/NotificationBellButton.ui'
import { Popover, PopoverContent, PopoverTrigger } from '@humanlayer/ui/components/popover.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { HorizontalTabChromeKey } from '@/components/horizontal-tabs/horizontalTabChromeKey'
import {
	HorizontalTabsProvider,
	HorizontalTabsProviderMessage,
} from '@/components/horizontal-tabs/HorizontalTabsProvider.ui'
import {
	advanceArrival,
	type ArrivalState,
	initialArrivalState,
	NotificationArrivalAnnouncer,
} from '@/components/notifications/NotificationArrivals.ui'
import { WiredNotificationList } from '@/components/notifications/WiredNotificationList.ui'
import { appHotkeyStream, hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { useHotkeyHelpStore } from '@/hooks/stores/hotkeyHelpStore'
import { useNotificationInboxStore } from '@/hooks/stores/notificationInboxStore'
import { type NotificationRows, notificationRowsStream } from '@/hooks/useNotificationRows.ui'
import { horizontalTabDestinationOf, openNotification } from '@/hooks/useOpenNotification.ui'
import { formatShortcut, hotkeysCatalog } from '@/hotkeysCatalog'
import { nextJumpRow } from '@/lib/notifications/next-jump-row'
import type { NotificationRow } from '@/lib/notifications/notification-row'

const NO_ROWS: NotificationRows = { rows: [], synced: false }

const MountedNotificationBellMessage = UiSchema.TaggedEnum({
	ChangedRows: { value: opaque<NotificationRows>() },
	ChangedInboxOpen: { open: Schema.Boolean },
	ChangedHotkeyHelpOpen: { open: Schema.Boolean },
	ChangedPopoverOpen: { open: Schema.Boolean },
	PressedJumpToLatest: {},
})

// `useNotificationInboxStore.getState().setOpen(next)`.
const SetInboxOpen = Command.make('app/notifications/SetInboxOpen', { args: { open: Schema.Boolean } }, ({ open }) =>
	Effect.sync(() => {
		useNotificationInboxStore.getState().setOpen(open)
	}).pipe(Effect.as(Component.noop)),
)

// `openNotification(row)` of `useJumpToLatestHotkey`; `openedInTab`: the horizontal tabs took the destination.
const OpenLatestNotification = Command.make(
	'app/notifications/OpenLatestNotification',
	{ args: { row: opaque<NotificationRow>(), openedInTab: Schema.Boolean } },
	({ row, openedInTab }) =>
		(openedInTab ? openNotification(row, () => Effect.void) : openNotification(row)).pipe(
			Effect.as(Component.noop),
		),
)

const arrivalOf = (previous: ArrivalState | null, value: NotificationRows): ArrivalState =>
	previous === null ? initialArrivalState(value.rows) : advanceArrival(previous, value.rows, value.synced)

// The jump hotkey's options: it works from form fields too, and ahead of anything that listens later.
const JUMP_HOTKEY_OPTIONS = {
	enableOnFormTags: true,
	enableOnContentEditable: true,
	preventDefault: true,
	eventListenerOptions: { capture: true },
} as const

// The bell while it is drawn: the inbox popover over a tooltip'd button, the arrival toasts and the jump hotkey. The
// popover and its trigger share a `contents` wrapper, as a top-layer popup can't sit inside the trigger button.
const MountedNotificationBell = Html.component({
	name: 'MountedNotificationBell',
	props: Schema.Struct({ class: Schema.optional(Schema.String) }),
	model: Schema.Struct({
		rows: opaque<NotificationRows>(),
		// `useLatestArrival`'s state, started from the first rows read, as the hook started from its first render's rows.
		arrival: Schema.NullOr(opaque<ArrivalState>()),
		open: Schema.Boolean,
		isHotkeyHelpOpen: Schema.Boolean,
		triggerId: Schema.String,
	}),
	message: MountedNotificationBellMessage,
	reads: { tabs: { owner: HorizontalTabsProvider, optional: true } },
	restore: false,
}).make({
	// The kit places the popup against a trigger by id: without an explicit one it can land at the top-left corner.
	init: () => ({
		rows: NO_ROWS,
		arrival: null,
		open: useNotificationInboxStore.getState().open,
		isHotkeyHelpOpen: useHotkeyHelpStore.getState().isOpen,
		triggerId: `notification-bell-${crypto.randomUUID()}`,
	}),
	update: {
		ChangedRows: ($, { value }) => $.evolve({ rows: value, arrival: arrivalOf($.model.arrival, value) }),
		ChangedInboxOpen: ($, { open }) => $.evolve({ open }),
		ChangedHotkeyHelpOpen: ($, { open }) => $.evolve({ isHotkeyHelpOpen: open }),
		ChangedPopoverOpen: ($, { open }) => $.evolve({ open }).run(SetInboxOpen.make({ open })),
		PressedJumpToLatest: ($) => {
			const row = nextJumpRow($.model.rows.rows, useNotificationInboxStore.getState().opened)
			if (!row) {
				return $.run(SetInboxOpen.make({ open: true }))
			}
			const destination = $.reads.tabs?.isAvailable === true ? horizontalTabDestinationOf(row) : undefined
			const step = $.run(OpenLatestNotification.make({ row, openedInTab: destination !== undefined }))
			if (destination === undefined) {
				return step
			}
			return step.send(
				HorizontalTabsProvider,
				HorizontalTabsProviderMessage.RequestedOpenNotificationDestination({ destination }),
			)
		},
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'rows',
			notificationRowsStream().pipe(Stream.map((value) => MountedNotificationBellMessage.ChangedRows({ value }))),
		),
		Subscription.make(
			'inbox-open',
			zustandStream(useNotificationInboxStore, (state) => state.open).pipe(
				Stream.map((open) => MountedNotificationBellMessage.ChangedInboxOpen({ open })),
			),
		),
		Subscription.make(
			'hotkey-help-open',
			zustandStream(useHotkeyHelpStore, (state) => state.isOpen).pipe(
				Stream.map((open) => MountedNotificationBellMessage.ChangedHotkeyHelpOpen({ open })),
			),
		),
		!model.isHotkeyHelpOpen &&
			Subscription.make(
				'jump-to-latest-hotkey',
				appHotkeyStream(
					hotkeysCatalog.global.shortcuts.latestNotification.reactHotkeys,
					JUMP_HOTKEY_OPTIONS,
				).pipe(Stream.map(() => MountedNotificationBellMessage.PressedJumpToLatest())),
			),
		// The popup's content was wrapped in the `NOTIFICATION_BELL` hotkey scope: it holds while the popover is open.
		model.open &&
			Subscription.make(
				'notification-bell-scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.NOTIFICATION_BELL,
					rootScopeDisabled: true,
					componentName: 'NotificationBell',
				}),
			),
	],
	view: (h, model) => {
		const { rows } = model.rows
		const arrival = model.arrival?.arrival ?? null
		return Popover(h, {
			props: { open: model.open, align: 'end', sideOffset: 4, finalFocus: false, triggerId: model.triggerId },
			onEmit: { ChangedOpen: ({ open }) => MountedNotificationBellMessage.ChangedPopoverOpen({ open }) },
			view: (popover) =>
				h.div.class('contents').children(
					PopoverContent(h, popover, {
						class: 'w-[30rem] rounded-none border-0 bg-muted p-0 shadow-xl',
						children: [WiredNotificationList(h, { props: { rows } })],
					}),
					Tooltip(h, {
						props: { side: 'bottom' },
						view: (tooltip) =>
							TooltipTrigger(
								tooltip,
								PopoverTrigger(
									popover,
									NotificationBellButton(h, {
										count: rows.length,
										ringCount: arrival?.id ?? 0,
										class: h.props.class,
									}).attr('id', model.triggerId),
								),
							).children(
								TooltipContent(h, tooltip, {
									children: [
										h.p
											.class('flex items-center gap-1')
											.children(
												'Notifications · open latest',
												' ',
												KeyboardShortcut(h, { size: 'xs' }).children(
													formatShortcut(
														hotkeysCatalog.global.shortcuts.latestNotification.display,
													),
												),
											),
									],
								}),
							),
					}),
					arrival ? NotificationArrivalAnnouncer(h, { props: { arrival } }) : null,
				),
		})
	},
})

// The notification bell. Draw it as `WiredNotificationBell(h, { props: { placement: 'tab-strip' | 'page', class? } })`.
// The page bell is hidden while the tab strip shows its own, and the strip's own is drawn only by the strip. Give each
// one drawn in a view its own `key`.
export const WiredNotificationBell = Html.component({
	name: 'WiredNotificationBell',
	props: Schema.Struct({ placement: Schema.Literals(['tab-strip', 'page']), class: Schema.optional(Schema.String) }),
	model: Schema.Struct({}),
	message: Schema.Never,
	reads: { chrome: { owner: HorizontalTabChromeKey, optional: true } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		if (h.props.placement === 'page' && h.reads.chrome?.isStripVisible === true) {
			return h.text('')
		}
		return MountedNotificationBell(h, { props: { class: h.props.class } })
	},
})
