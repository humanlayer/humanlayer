import { Command, Component, UiSchema } from '@effect/ui'
import { BrowserHost, Html } from '@effect/ui/html'
import { NotificationToast } from '@humanlayer/ui/components/notifications/NotificationToast.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import type { ParsedLocation } from '@tanstack/react-router'
import { Clock, Effect, Exit, Fiber, Option, Schema, Scope, Stream } from 'effect'
import { createElement } from 'react'
import { toast } from 'sonner'

import { notificationRowView } from '@/components/notifications/notification-row-view'
import { readRouter } from '@/effect-ui/router.ui'
import { NOTIFICATION_ARRIVAL_TOAST_ID, useNotificationInboxStore } from '@/hooks/stores/notificationInboxStore'
import { openNotification } from '@/hooks/useOpenNotification.ui'
import { orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { formatShortcut, hotkeysCatalog } from '@/hotkeysCatalog'
import { createCommentNotificationSoundPlayer } from '@/lib/comment-notification-sound'
import type {
	NotificationDestination,
	NotificationKind,
	NotificationRow as Row,
} from '@/lib/notifications/notification-row'

export const ARRIVAL_TOAST_DURATION_MS = 6_000
export const SOUNDED_KINDS = new Set<NotificationKind>([
	'approval',
	'prompt_invite',
	'artifact_comment',
	'thread_reply',
	'diff_comment',
])

export const playArrivalSound = createCommentNotificationSoundPlayer()

export interface NotificationArrival {
	id: number
	rows: Row[]
}

export function isViewingDestination(destination: NotificationDestination, location: ParsedLocation): boolean {
	const search = location.search as Record<string, unknown>
	switch (destination.kind) {
		case 'session':
			return location.pathname === `/sessions/${destination.sessionId}`
		case 'workspace-setup':
			return location.pathname === `/tasks/${destination.taskId}`
		case 'artifact-comment':
			return search.artifactId === destination.artifactId
		case 'diff-comment':
			return false
	}
}

// `useLatestArrival(rows, synced)`: its two `useState` values, for a Model. Start from `initialArrivalState(rows)` and
// replace the state with `advanceArrival(state, rows, synced)` whenever the rows or `synced` change, as the hook did in
// render. The same object comes back when nothing arrived.
export interface ArrivalState {
	readonly announcedUpTo: number
	readonly arrival: NotificationArrival | null
}

const newestAtOf = (rows: ReadonlyArray<Row>): number =>
	rows.reduce((newest, row) => Math.max(newest, row.at), Number.NEGATIVE_INFINITY)

export const initialArrivalState = (rows: ReadonlyArray<Row>): ArrivalState => ({
	announcedUpTo: newestAtOf(rows),
	arrival: null,
})

export const advanceArrival = (state: ArrivalState, rows: ReadonlyArray<Row>, synced: boolean): ArrivalState => {
	const newestAt = newestAtOf(rows)
	if (newestAt <= state.announcedUpTo) {
		return state
	}
	return {
		announcedUpTo: newestAt,
		arrival: synced
			? { id: (state.arrival?.id ?? 0) + 1, rows: rows.filter((row) => row.at > state.announcedUpTo) }
			: state.arrival,
	}
}

const RecentToast = Schema.Struct({ key: Schema.String, at: Schema.Number })

const ArrivalToastMessage = UiSchema.TaggedEnum({ ClickedOpen: {}, ClickedShowAll: {}, ClickedClose: {} })

const OpenToastNotification = Command.make(
	'app/notifications/OpenToastNotification',
	{ args: { row: opaque<Row>() } },
	({ row }) => openNotification(row).pipe(Effect.as(Component.noop)),
)

const ShowAllNotifications = Command.make('app/notifications/ShowAllNotifications', {}, () =>
	Effect.sync(() => {
		useNotificationInboxStore.getState().setOpen(true)
		return Component.noop
	}),
)

const DismissArrivalToast = Command.make(
	'app/notifications/DismissArrivalToast',
	{ args: { toastId: Schema.Union([Schema.String, Schema.Number]) } },
	({ toastId }) =>
		Effect.sync(() => {
			toast.dismiss(toastId)
			return Component.noop
		}),
)

// The body of the arrival toast. Sonner draws it, so it is mounted into a host element inside `toast.custom`, and its three
// buttons act on their own (open the notification, open the inbox, dismiss the toast).
const ArrivalToastProps = Schema.Struct({
	row: opaque<Row>(),
	toastId: Schema.Union([Schema.String, Schema.Number]),
	headline: Schema.String,
	subject: Schema.String,
	moreCount: Schema.Number,
	shortcut: Schema.String,
})

const ArrivalToast = Html.component({
	name: 'NotificationArrivalToast',
	props: ArrivalToastProps,
	model: Schema.Struct({}),
	message: ArrivalToastMessage,
}).make({
	init: () => ({}),
	update: {
		ClickedOpen: ($) => $.run(OpenToastNotification.make({ row: $.props.row })),
		ClickedShowAll: ($) => $.run(ShowAllNotifications.make({})),
		ClickedClose: ($) => $.run(DismissArrivalToast.make({ toastId: $.props.toastId })),
	},
	view: (h) => {
		const { row, headline, subject, moreCount, shortcut } = h.props
		return NotificationToast(h, {
			kind: row.kind,
			headline,
			subject,
			moreCount,
			shortcut,
			onOpen: ArrivalToastMessage.ClickedOpen(),
			onShowAll: ArrivalToastMessage.ClickedShowAll(),
			onClose: ArrivalToastMessage.ClickedClose(),
		})
	},
})

// The toast's React element: an empty host that mounts the body as its own root and unmounts it with the toast.
const arrivalToastElement = (input: typeof ArrivalToastProps.Type) =>
	createElement('div', {
		style: { display: 'contents' },
		ref: (container: HTMLDivElement | null) => {
			if (container === null) {
				return
			}
			const scope = Scope.makeUnsafe()
			const mounting = Effect.runFork(
				BrowserHost.mountEffect(ArrivalToast, input, container, {
					head: false,
					key: `notification-arrival-toast-${input.toastId}`,
				}).pipe(Scope.provide(scope)),
			)
			return () => {
				Effect.runFork(Fiber.interrupt(mounting).pipe(Effect.andThen(Scope.close(scope, Exit.void))))
			}
		},
	})

const NotificationArrivalAnnouncerMessage = UiSchema.TaggedEnum({
	ArrivedRows: { arrivals: opaque<ReadonlyArray<Row>>() },
	CompletedAnnounceArrivals: { recentlyToasted: Schema.Array(RecentToast) },
})

// `useArrivalToast`'s callback: the sound for the kinds that have one, then the toast, unless the inbox is open or the
// user is already looking at every arrival. `recentlyToasted` is the hook's ref: what the toast counted as "more".
const AnnounceArrivals = Command.make(
	'app/notifications/AnnounceArrivals',
	{ args: { arrivals: opaque<ReadonlyArray<Row>>(), recentlyToasted: Schema.Array(RecentToast) } },
	({ arrivals, recentlyToasted }) =>
		Effect.gen(function* () {
			if (arrivals.some((row) => SOUNDED_KINDS.has(row.kind))) {
				playArrivalSound()
			}
			const unchanged = NotificationArrivalAnnouncerMessage.CompletedAnnounceArrivals({ recentlyToasted })
			if (useNotificationInboxStore.getState().open) {
				return unchanged
			}
			const { location } = readRouter().state
			const announced = arrivals.filter((row) => !isViewingDestination(row.destination, location))
			const [newest] = announced
			if (!newest) {
				return unchanged
			}
			const now = yield* Clock.currentTimeMillis
			const announcedKeys = new Set(announced.map((row) => row.key))
			const nextRecent = [
				...recentlyToasted.filter(
					(entry) => now - entry.at < ARRIVAL_TOAST_DURATION_MS && !announcedKeys.has(entry.key),
				),
				...announced.map((row) => ({ key: row.key, at: now })),
			]
			const members = yield* Stream.runHead(orgMembersStream()).pipe(Effect.map(Option.getOrUndefined))
			const view = notificationRowView(newest, members?.membersMap ?? new Map())
			const props = {
				row: newest,
				headline: view.actorName ? `${view.actorName} ${view.action}` : view.action,
				subject: view.subject,
				moreCount: nextRecent.length - 1,
				shortcut: formatShortcut(hotkeysCatalog.global.shortcuts.latestNotification.display),
			}
			yield* Effect.sync(() => {
				toast.custom((toastId) => arrivalToastElement({ ...props, toastId }), {
					id: NOTIFICATION_ARRIVAL_TOAST_ID,
					duration: ARRIVAL_TOAST_DURATION_MS,
					className: '!border-0 !bg-transparent !p-0 !shadow-none',
				})
			})
			return NotificationArrivalAnnouncerMessage.CompletedAnnounceArrivals({ recentlyToasted: nextRecent })
		}),
)

const ArrivalAnnouncementEvents = UiSchema.TaggedEnum({ Arrived: { arrivals: opaque<ReadonlyArray<Row>>() } })

// Reports the arrivals it was mounted for, once: a new `key` is a new announcement. Draws nothing.
const ArrivalAnnouncement = Html.component({
	name: 'NotificationArrivalAnnouncement',
	props: Schema.Struct({ arrivals: opaque<ReadonlyArray<Row>>() }),
	model: Schema.Struct({}),
	message: Schema.Never,
	events: ArrivalAnnouncementEvents,
}).make({
	init: ($) => $.set({}).emit(ArrivalAnnouncementEvents.Arrived({ arrivals: $.props.arrivals })),
	update: {},
	view: (h) => h.text(''),
})

// Plays the sound and shows the toast for each new arrival. Draw it while `arrival` is not null:
// `NotificationArrivalAnnouncer(h, { props: { arrival } })`. A new `arrival.id` is a new announcement; the "more" count
// carries across them while this stays drawn, as the hook's ref did. Draws nothing.
export const NotificationArrivalAnnouncer = Html.component({
	name: 'NotificationArrivalAnnouncer',
	props: Schema.Struct({ arrival: opaque<NotificationArrival>() }),
	model: Schema.Struct({ recentlyToasted: Schema.Array(RecentToast) }),
	message: NotificationArrivalAnnouncerMessage,
}).make({
	init: () => ({ recentlyToasted: [] }),
	update: {
		ArrivedRows: ($, { arrivals }) =>
			$.run(AnnounceArrivals.make({ arrivals, recentlyToasted: $.model.recentlyToasted })),
		CompletedAnnounceArrivals: ($, { recentlyToasted }) => $.evolve({ recentlyToasted }),
	},
	view: (h) =>
		ArrivalAnnouncement(h, {
			key: String(h.props.arrival.id),
			props: { arrivals: h.props.arrival.rows },
			onEmit: { Arrived: ({ arrivals }) => NotificationArrivalAnnouncerMessage.ArrivedRows({ arrivals }) },
		}),
})
