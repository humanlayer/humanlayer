import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { Bell, FileText, GitPullRequest, Kanban, PanelLeft, Search, SquarePen } from 'lucide'

import {
	HorizontalTabsProvider,
	HorizontalTabsProviderMessage,
} from '@/components/horizontal-tabs/HorizontalTabsProvider.ui'
import { SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { hrefOf, navigate, routerStateStream } from '@/effect-ui/router.ui'
import { horizontalTabDestinationOf } from '@/hooks/useOpenNotification.ui'
import type { NotificationRow } from '@/lib/notifications/notification-row'
import { AccountMenu } from '@/minimalist/components/AccountMenu.ui'
import { AttentionList } from '@/minimalist/components/AttentionList.ui'
import { ProjectList } from '@/minimalist/components/ProjectList.ui'
import { ResizeHandle } from '@/minimalist/components/ResizeHandle.ui'
import { UpdateLine } from '@/minimalist/components/UpdateNotices.ui'
import { type MinimalistInbox, minimalistInboxStream, openMinimalistNotification } from '@/minimalist/lib/inbox.ui'
import { shortcutHint } from '@/minimalist/lib/shortcuts'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'

const NavTarget = Schema.Literals(['/', '/board', '/pull-requests', '/artifacts'])

const SidebarMessage = UiSchema.TaggedEnum({
	ChangedInbox: { inbox: opaque<MinimalistInbox>() },
	ChangedPathname: { pathname: Schema.String, searched: Schema.Boolean },
	ChangedOffline: { offline: Schema.Boolean },
	ClickedSearch: {},
	ClickedAttention: {},
	ClickedCloseSidebar: {},
	ClickedNavLink: { to: NavTarget },
	ClickedSyncLink: {},
	RequestedToastAccountMenu: { text: Schema.String },
	RequestedOpenNotificationAttentionList: { row: opaque<NotificationRow>() },
	RequestedCloseSidebarOnNarrowAttentionList: {},
})

const GoToPage = Command.make('app/minimalist/Sidebar/GoToPage', { args: { to: NavTarget } }, ({ to }) =>
	navigate({ to }).pipe(Effect.as(Component.noop)),
)

const GoToSyncSettings = Command.make('app/minimalist/Sidebar/GoToSyncSettings', {}, () =>
	navigate({ to: '/settings/sync' }).pipe(Effect.as(Component.noop)),
)

// `openNotification(row)` of `useMinimalistInbox()`; the hook ended with `closeSidebarOnNarrow()`, which the update sends.
// `openedInTab`: the horizontal tabs took the destination, so only the bookkeeping is left.
const OpenNotification = Command.make(
	'app/minimalist/Sidebar/OpenNotification',
	{ args: { row: opaque<NotificationRow>(), openedInTab: Schema.Boolean } },
	({ row, openedInTab }) =>
		(openedInTab ? openMinimalistNotification(row, () => Effect.void) : openMinimalistNotification(row)).pipe(
			Effect.as(Component.noop),
		),
)

const isPlainLeftClick = (click: {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}) => click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

// The router's `<Link>` marks the page you are on (or under) active: a path counts when it is the link's or below it.
const isActivePath = (pathname: string, to: string) => pathname === to || pathname.startsWith(`${to}/`)

// `useSyncInternal().tracker`'s offline collections, as whether any is offline.
const offlineStream = (): Stream.Stream<boolean> =>
	bridgeStream(SyncInternalBridge).pipe(
		Stream.switchMap((internal) =>
			internal === null
				? Stream.make(false)
				: storeStream({
						subscribe: (changed) => internal.tracker.onOfflineChange(() => changed()),
						read: () => internal.tracker.getOfflineCollections().length > 0,
					}),
		),
	)

/**
 * The "What needs you" switch counts the same shared rows as the list. Pressed while the attention view shows. The label
 * says how many rows wait.
 */
const AttentionButton = (
	h: Html.H<typeof SidebarMessage.Type>,
	input: { readonly count: number; readonly pressed: boolean },
) => {
	const label = input.count > 0 ? `What needs you: ${input.count}` : 'What needs you'
	return h.button
		.attrs({ type: 'button', title: label, 'aria-label': label, 'aria-pressed': String(input.pressed) })
		.class('attention')
		.on('click', SidebarMessage.ClickedAttention())
		.children(
			Icon(h, 'Bell', Bell, { class: 'i', strokeWidth: 1.6 }),
			input.count > 0 ? h.span.class('dot').attr('aria-hidden', 'true') : null,
		)
}

const navLink = (
	h: Html.H<typeof SidebarMessage.Type>,
	input: { readonly to: typeof NavTarget.Type; readonly active: boolean },
) =>
	h.a
		.attr('href', hrefOf({ to: input.to }))
		.class(input.active ? 'sel' : undefined)
		.attr('data-status', input.active ? 'active' : undefined)
		.attr('aria-current', input.active ? 'page' : undefined)
		.on(
			'click',
			(click) => (isPlainLeftClick(click) ? SidebarMessage.ClickedNavLink({ to: input.to }) : undefined),
			{
				preventDefault: true,
			},
		)

/**
 * The minimalist frame's sidebar: brand and switches, the main navigation, the project list or the attention list, the
 * sync and update lines, the account menu and the resize edge. Draw it under a `UiProvider` and an `UpdateProvider`:
 *   Sidebar(h, { props: {} })
 * Where the horizontal tabs are available a notification opens in a tab, as `useOpenNotification` did. A modified click
 * on a link (new tab) does not close the sidebar on a narrow window, which the React `onClick` did.
 */
export const Sidebar = Html.component({
	name: 'MinimalistSidebar',
	props: Schema.Struct({}),
	model: Schema.Struct({
		inbox: opaque<MinimalistInbox>(),
		pathname: Schema.String,
		searched: Schema.Boolean,
		offline: Schema.Boolean,
	}),
	message: SidebarMessage,
	restore: false,
	reads: { ui: UiProvider, tabs: { owner: HorizontalTabsProvider, optional: true } },
}).make({
	init: () => ({ inbox: { rows: [], synced: false }, pathname: '', searched: false, offline: false }),
	update: {
		ChangedInbox: ($, { inbox }) => $.evolve({ inbox }),
		ChangedPathname: ($, { pathname, searched }) => $.evolve({ pathname, searched }),
		ChangedOffline: ($, { offline }) => $.evolve({ offline }),
		ClickedSearch: ($) => $.send(UiProvider, UiStateMessage.ChangedSearchOpen({ open: true })),
		ClickedAttention: ($) => $.send(UiProvider, UiStateMessage.ToggledAttentionView()),
		ClickedCloseSidebar: ($) => $.send(UiProvider, UiStateMessage.ToggledSidebar()),
		ClickedNavLink: ($, { to }) =>
			$.send(UiProvider, UiStateMessage.RequestedSidebarCloseOnNarrow()).run(GoToPage.make({ to })),
		ClickedSyncLink: ($) => $.run(GoToSyncSettings.make({})),
		RequestedToastAccountMenu: ($, { text }) => $.send(UiProvider, UiStateMessage.ShowedToast({ text })),
		RequestedOpenNotificationAttentionList: ($, { row }) => {
			const destination = $.reads.tabs?.isAvailable === true ? horizontalTabDestinationOf(row) : undefined
			const step = $.send(UiProvider, UiStateMessage.RequestedSidebarCloseOnNarrow()).run(
				OpenNotification.make({ row, openedInTab: destination !== undefined }),
			)
			return destination === undefined
				? step
				: step.send(
						HorizontalTabsProvider,
						HorizontalTabsProviderMessage.RequestedOpenNotificationDestination({ destination }),
					)
		},
		RequestedCloseSidebarOnNarrowAttentionList: ($) =>
			$.send(UiProvider, UiStateMessage.RequestedSidebarCloseOnNarrow()),
	},
	subscriptions: () => [
		Subscription.make(
			'inbox',
			minimalistInboxStream().pipe(Stream.map((inbox) => SidebarMessage.ChangedInbox({ inbox }))),
		),
		Subscription.make(
			'pathname',
			routerStateStream(
				(state) => `${state.location.pathname}${state.location.searchStr === '' ? '' : '?'}`,
			).pipe(
				Stream.map((key) =>
					// `activeOptions: { exact: true }` also compares the search, so `/?task=…` is not the new-task page.
					SidebarMessage.ChangedPathname({ pathname: key.replace(/\?$/, ''), searched: key.endsWith('?') }),
				),
			),
		),
		Subscription.make(
			'offline',
			offlineStream().pipe(Stream.map((offline) => SidebarMessage.ChangedOffline({ offline }))),
		),
	],
	view: (h, model) => {
		const { attentionView } = h.reads.ui
		const { pathname, searched } = model
		const syncActive = isActivePath(pathname, '/settings/sync')
		return h.aside
			.attr('aria-label', 'Projects and tasks')
			.class('sidebar')
			.children(
				h.div
					.key('brand')
					.class('brand')
					.children(
						'HumanLayer',
						h.span.class('sp'),
						h.span.class('ic').children(
							h.button
								.attrs({ type: 'button', title: 'Search', 'aria-label': 'Search' })
								.on('click', SidebarMessage.ClickedSearch())
								.children(Icon(h, 'Search', Search, { class: 'i', strokeWidth: 1.6 })),
							AttentionButton(h, { count: model.inbox.rows.length, pressed: attentionView }),
							h.button
								.attrs({ type: 'button', title: 'Close sidebar', 'aria-label': 'Close sidebar' })
								.on('click', SidebarMessage.ClickedCloseSidebar())
								.children(Icon(h, 'PanelLeft', PanelLeft, { class: 'i', strokeWidth: 1.6 })),
						),
					),
				h.nav
					.key('nav')
					.attr('aria-label', 'Main navigation')
					.class('nav')
					.children(
						navLink(h, { to: '/', active: pathname === '/' && !searched }).children(
							Icon(h, 'SquarePen', SquarePen, { class: 'i', strokeWidth: 1.6 }),
							'New task',
							h.span.class('kbd hover-kbd').children(shortcutHint('new-task')),
						),
						navLink(h, { to: '/board', active: isActivePath(pathname, '/board') }).children(
							Icon(h, 'Kanban', Kanban, { class: 'i', strokeWidth: 1.6 }),
							'Board',
						),
						navLink(h, { to: '/pull-requests', active: isActivePath(pathname, '/pull-requests') }).children(
							Icon(h, 'GitPullRequest', GitPullRequest, { class: 'i', strokeWidth: 1.6 }),
							'Pull requests',
						),
						navLink(h, { to: '/artifacts', active: isActivePath(pathname, '/artifacts') }).children(
							Icon(h, 'FileText', FileText, { class: 'i', strokeWidth: 1.6 }),
							'Artifacts',
						),
					),
				h.div
					.key('list')
					.class('list')
					.children(
						attentionView
							? AttentionList(h, {
									props: { rows: model.inbox.rows, synced: model.inbox.synced },
									onEmit: {
										RequestedOpenNotification: ({ row }) =>
											SidebarMessage.RequestedOpenNotificationAttentionList({ row }),
										RequestedCloseSidebarOnNarrow: () =>
											SidebarMessage.RequestedCloseSidebarOnNarrowAttentionList(),
									},
								})
							: ProjectList(h, { props: {} }),
					),
				model.offline
					? h.a
							.key('sync-line')
							.attr('href', hrefOf({ to: '/settings/sync' }))
							.attr('title', 'Sync is down, so what you see may be out of date')
							.class('sync-line')
							.attr('data-status', syncActive ? 'active' : undefined)
							.attr('aria-current', syncActive ? 'page' : undefined)
							.on(
								'click',
								(click) => (isPlainLeftClick(click) ? SidebarMessage.ClickedSyncLink() : undefined),
								{
									preventDefault: true,
								},
							)
							.children(h.span.class('spin'), 'Reconnecting…')
					: null,
				UpdateLine(h, { key: 'update-line', props: {} }),
				AccountMenu(h, {
					key: 'account-menu',
					props: {},
					onEmit: { RequestedToast: ({ text }) => SidebarMessage.RequestedToastAccountMenu({ text }) },
				}),
				ResizeHandle(h, { key: 'resize', props: { pane: 'sidebar', edge: 'right' } }),
			)
	},
})
