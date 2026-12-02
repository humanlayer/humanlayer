import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarGroupContent,
	SidebarGroupLabel,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	type SidebarParts,
} from '@humanlayer/ui/components/sidebar.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import type { NavigateOptions, RegisteredRouter } from '@tanstack/react-router'
import type { useAuth } from '@workos-inc/authkit-react'
import { Effect, Schema, Stream } from 'effect'
import { BarChart, Download, FileText, Gauge, Mail, Settings, Users } from 'lucide'
import type { IconNode } from 'lucide'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { hrefOf, navigate, pathnameStream, readRouter } from '@/effect-ui/router.ui'
import { userInfoStream } from '@/hooks/useUserInfo.ui'

import { AdminRequestQueueBadge } from './AdminRequestQueueBadge.ui'
import { NavUser } from './NavUser.ui'

type SidebarUrl =
	| '/install'
	| '/tasks'
	| '/metrics'
	| '/admin/advanced-metrics'
	| '/admin/users'
	| '/admin/invitations'
	| '/settings'

interface SidebarItem {
	readonly url: SidebarUrl
	readonly title: string
	// The `lucide-react` export name and the icon data of `lucide`.
	readonly iconName: string
	readonly icon: IconNode
	readonly badge?: boolean
}

const SidebarUrlSchema = Schema.Literals([
	'/install',
	'/tasks',
	'/metrics',
	'/admin/advanced-metrics',
	'/admin/users',
	'/admin/invitations',
	'/settings',
])

const optionsOf = (url: SidebarUrl): NavigateOptions<RegisteredRouter> => ({ to: url })

const withoutTrailingSlash = (pathname: string) =>
	pathname.endsWith('/') && pathname !== '/' ? pathname.slice(0, -1) : pathname

// What a `<Link>` marks as active by default: its path is a segment prefix of the location's.
const isLinkActive = (pathname: string, url: SidebarUrl) => {
	const current = withoutTrailingSlash(pathname).split('/')
	return withoutTrailingSlash(url)
		.split('/')
		.every((segment, i) => segment === current[i])
}

const itemsOf = (isAdmin: boolean, advancedMetricsVisible: boolean) => {
	const items: SidebarItem[] = [
		{ title: 'Install', url: '/install', iconName: 'Download', icon: Download },
		{ title: 'Artifacts', url: '/tasks', iconName: 'FileText', icon: FileText },
		{ title: 'Team Metrics', url: '/metrics', iconName: 'BarChart', icon: BarChart },
	]

	// Mirrors the /admin/advanced-metrics route guard: entitled org, and either an admin or an org
	// that shares the page with every member.
	if (advancedMetricsVisible) {
		items.push({ title: 'Advanced Metrics', url: '/admin/advanced-metrics', iconName: 'Gauge', icon: Gauge })
	}

	if (isAdmin) {
		items.push(
			{ title: 'Users', url: '/admin/users', iconName: 'Users', icon: Users },
			{ title: 'Invitations', url: '/admin/invitations', iconName: 'Mail', icon: Mail, badge: true },
			{ title: 'Settings', url: '/settings', iconName: 'Settings', icon: Settings },
		)
	}
	return items
}

const isAdminOf = (auth: ReturnType<typeof useAuth>) => auth.roles?.includes('admin') ?? false

const AppSidebarContentMessage = UiSchema.TaggedEnum({
	ChangedPathname: { pathname: Schema.String },
	ChangedIsAdmin: { isAdmin: Schema.Boolean },
	ChangedAdvancedMetricsVisible: { visible: Schema.Boolean },
	ClickedLink: { url: SidebarUrlSchema },
	PreloadedLink: { url: SidebarUrlSchema },
})

const GoToLink = Command.make('cloud/app-sidebar/GoToLink', { args: { url: SidebarUrlSchema } }, ({ url }) =>
	navigate(optionsOf(url)).pipe(Effect.as(Component.noop)),
)

// The router's `defaultPreload: 'intent'` on a `<Link>`: load the target route when the pointer or focus arrives.
const PreloadLink = Command.make('cloud/app-sidebar/PreloadLink', { args: { url: SidebarUrlSchema } }, ({ url }) =>
	Effect.promise(() =>
		readRouter()
			.preloadRoute(optionsOf(url))
			.then(
				() => undefined,
				() => undefined,
			),
	).pipe(Effect.as(Component.noop)),
)

// The navigation links of the sidebar.
const AppSidebarContent = Html.component({
	name: 'AppSidebarContent',
	model: Schema.Struct({
		pathname: Schema.String,
		isAdmin: Schema.Boolean,
		advancedMetricsVisible: Schema.Boolean,
	}),
	message: AppSidebarContentMessage,
}).make({
	init: () => ({ pathname: '', isAdmin: isAdminOf(readBridge(AuthBridge)), advancedMetricsVisible: false }),
	update: {
		ChangedPathname: ($, { pathname }) => $.evolve({ pathname }),
		ChangedIsAdmin: ($, { isAdmin }) => $.evolve({ isAdmin }),
		ChangedAdvancedMetricsVisible: ($, { visible }) => $.evolve({ advancedMetricsVisible: visible }),
		ClickedLink: ($, { url }) => $.run(GoToLink.make({ url })),
		PreloadedLink: ($, { url }) => $.run(PreloadLink.make({ url })),
	},
	subscriptions: () => [
		Subscription.make(
			'pathname',
			pathnameStream().pipe(Stream.map((pathname) => AppSidebarContentMessage.ChangedPathname({ pathname }))),
		),
		Subscription.make(
			'is-admin',
			bridgeStream(AuthBridge).pipe(
				Stream.map(isAdminOf),
				Stream.changes,
				Stream.map((isAdmin) => AppSidebarContentMessage.ChangedIsAdmin({ isAdmin })),
			),
		),
		Subscription.make(
			'advanced-metrics-visible',
			userInfoStream().pipe(
				Stream.map((info) => info.advancedMetricsVisible),
				Stream.changes,
				Stream.map((visible) => AppSidebarContentMessage.ChangedAdvancedMetricsVisible({ visible })),
			),
		),
	],
	view: (h, model) => {
		const Msg = AppSidebarContentMessage
		return SidebarContent(h).children(
			SidebarGroup(h).children(
				SidebarGroupLabel(h, { class: 'uppercase' }).children('HumanLayer Cloud'),
				SidebarGroupContent(h).children(
					SidebarMenu(h).children(
						itemsOf(model.isAdmin, model.advancedMetricsVisible).map((item) => {
							const isActive =
								item.url === '/tasks'
									? model.pathname.startsWith('/tasks') || model.pathname.startsWith('/artifacts')
									: model.pathname.startsWith(item.url)
							const linkActive = isLinkActive(model.pathname, item.url)
							return SidebarMenuItem(h)
								.key(item.title)
								.children(
									SidebarMenuButton(h, {
										isActive,
										element: h.a
											.attr('href', hrefOf(optionsOf(item.url)))
											.class(cn(linkActive && 'active'))
											.attr('aria-current', linkActive ? 'page' : undefined)
											.attr('data-status', linkActive ? 'active' : undefined)
											.on(
												'click',
												({ button, ctrl, meta, shift, alt }) =>
													button === 0 && !ctrl && !meta && !shift && !alt
														? Msg.ClickedLink({ url: item.url })
														: undefined,
												{ preventDefault: true },
											)
											.on('mouseenter', Msg.PreloadedLink({ url: item.url }))
											.on('focus', Msg.PreloadedLink({ url: item.url })),
									})
										.class('flex w-full items-center')
										.children(
											Icon(h, item.iconName, item.icon, { class: 'h-4 w-4' }),
											h.span.children(item.title),
											item.badge ? AdminRequestQueueBadge(h, { key: 'badge' }) : null,
										),
								)
						}),
					),
				),
			),
		)
	},
})

const AppSidebarFooterMessage = UiSchema.TaggedEnum({ ChangedSignedIn: { signedIn: Schema.Boolean } })

// The footer of the sidebar: the signed-in user's menu, and nothing while signed out.
const AppSidebarFooter = Html.component({
	name: 'AppSidebarFooter',
	props: Schema.Struct({ isMobile: Schema.Boolean }),
	model: Schema.Struct({ signedIn: Schema.Boolean }),
	message: AppSidebarFooterMessage,
}).make({
	init: () => ({ signedIn: !!readBridge(AuthBridge).user }),
	update: {
		ChangedSignedIn: ($, { signedIn }) => $.evolve({ signedIn }),
	},
	subscriptions: () => [
		Subscription.make(
			'signed-in',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => !!auth.user),
				Stream.changes,
				Stream.map((signedIn) => AppSidebarFooterMessage.ChangedSignedIn({ signedIn })),
			),
		),
	],
	view: (h, model) =>
		model.signedIn ? SidebarFooter(h).children(NavUser(h, { props: { isMobile: h.props.isMobile } })) : h.text(''),
})

// The app's sidebar: `AppSidebar(h, sidebar)` inside the `SidebarProvider` closure, with `sidebar` its `SidebarParts`.
export const AppSidebar = <Msg>(h: Html.H<Msg>, sidebar: SidebarParts) =>
	Sidebar(h, sidebar, {
		children: [
			AppSidebarContent(h, { key: 'content' }),
			AppSidebarFooter(h, { key: 'footer', props: { isMobile: sidebar.isMobile } }),
		],
	})
