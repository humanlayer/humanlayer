import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	Breadcrumb,
	BreadcrumbItem,
	BreadcrumbLink,
	BreadcrumbList,
	BreadcrumbPage,
	BreadcrumbSeparator,
} from '@humanlayer/ui/components/breadcrumb.ui'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema } from 'effect'

import { NewHorizontalTabButton } from '@/components/horizontal-tabs/NewHorizontalTabButton.ui'
import { WiredNotificationBell } from '@/components/notifications/WiredNotificationBell.ui'
import { hrefOf, navigate, readRouter } from '@/effect-ui/router.ui'

import { getSettingsSectionTitle, isSettingsSection } from './settings-sections'

const BreadcrumbLinkName = Schema.Literals(['home', 'settings', 'projects'])
type BreadcrumbLinkName = typeof BreadcrumbLinkName.Type

// The three `<Link>`s of the breadcrumb: where each goes and whether it replaces the history entry.
const LINKS = {
	home: { to: '/sessions' },
	settings: { to: '/settings', replace: true },
	projects: { to: '/settings/projects', replace: true },
} as const

const SettingsBreadcrumbMessage = UiSchema.TaggedEnum({
	ClickedLink: { link: BreadcrumbLinkName },
	PreloadedLink: { link: BreadcrumbLinkName },
})

const GoToLink = Command.make('app/settings/GoToBreadcrumbLink', { args: { link: BreadcrumbLinkName } }, ({ link }) =>
	navigate(LINKS[link]).pipe(Effect.as(Component.noop)),
)

// The router's `defaultPreload: 'intent'` on a `<Link>`: load the target route when the pointer or focus arrives.
const PreloadLink = Command.make(
	'app/settings/PreloadBreadcrumbLink',
	{ args: { link: BreadcrumbLinkName } },
	({ link }) =>
		Effect.promise(() =>
			readRouter()
				.preloadRoute(LINKS[link])
				.then(
					() => undefined,
					() => undefined,
				),
		).pipe(Effect.as(Component.noop)),
)

const isPlainLeftClick = (click: {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}) => click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

// The router's `<Link>` marks itself active when the location is at or below its target.
const isActiveLink = (pathname: string, link: BreadcrumbLinkName): boolean => {
	const { to } = LINKS[link]
	return pathname === to || pathname.startsWith(`${to}/`)
}

export const SettingsBreadcrumbProps = Schema.Struct({ pathname: Schema.String })

/**
 * The breadcrumb row above the settings pages: HumanLayer, Settings, the open section and, while a project is being
 * created, New. It ends with the new-tab button and the notification bell. Draw it as
 * `SettingsBreadcrumb(h, { props: { pathname } })` below the `HorizontalTabsProvider` and `HorizontalTabChrome`.
 */
export const SettingsBreadcrumb = Html.component({
	name: 'SettingsBreadcrumb',
	props: SettingsBreadcrumbProps,
	model: Schema.Struct({}),
	message: SettingsBreadcrumbMessage,
	restore: false,
}).make({
	init: () => ({}),
	update: {
		ClickedLink: ($, { link }) => $.run(GoToLink.make({ link })),
		PreloadedLink: ($, { link }) => $.run(PreloadLink.make({ link })),
	},
	view: (h) => {
		const { pathname } = h.props
		const Msg = SettingsBreadcrumbMessage
		const section = pathname.split('/').filter(Boolean)[1]
		const sectionLabel = isSettingsSection(section) ? getSettingsSectionTitle(section) : undefined
		const creatingProject = pathname === '/settings/projects/new'

		const link = (name: BreadcrumbLinkName) => {
			const active = isActiveLink(pathname, name)
			return h.a
				.attr('href', hrefOf(LINKS[name]))
				.class(cn(active && 'active'))
				.attr('aria-current', active ? 'page' : undefined)
				.attr('data-status', active ? 'active' : undefined)
				.on('click', (click) => (isPlainLeftClick(click) ? Msg.ClickedLink({ link: name }) : undefined), {
					preventDefault: true,
				})
				.on('mouseenter', Msg.PreloadedLink({ link: name }))
				.on('focus', Msg.PreloadedLink({ link: name }))
		}

		return Breadcrumb(h)
			.attr('data-tauri-drag-region', 'true')
			.class('flex h-9 items-center py-1 font-mono text-sm shrink-0 px-8 min-w-0 w-full overflow-hidden')
			.children(
				BreadcrumbList(h, {
					class: 'min-w-0 flex-1 flex-nowrap overflow-hidden [&_[data-slot=breadcrumb-separator]]:shrink-0',
				})
					.attr('data-tauri-drag-region', 'true')
					.children(
						BreadcrumbItem(h, { class: 'shrink-0' }).children(
							BreadcrumbLink(h, { class: 'cursor-pointer', element: link('home') }).children(
								'HumanLayer',
							),
						),
						BreadcrumbSeparator(h),
						BreadcrumbItem(h, { class: 'shrink-0' }).children(
							sectionLabel
								? BreadcrumbLink(h, { class: 'cursor-pointer', element: link('settings') }).children(
										'Settings',
									)
								: BreadcrumbPage(h).children('Settings'),
						),
						sectionLabel
							? [
									BreadcrumbSeparator(h),
									BreadcrumbItem(h, { class: 'shrink-0' }).children(
										creatingProject
											? BreadcrumbLink(h, { element: link('projects') }).children(sectionLabel)
											: BreadcrumbPage(h).children(sectionLabel),
									),
								]
							: null,
						creatingProject
							? [BreadcrumbSeparator(h), BreadcrumbItem(h).children(BreadcrumbPage(h).children('New'))]
							: null,
					),
				NewHorizontalTabButton(h, { props: { class: 'ml-2' } }),
				WiredNotificationBell(h, { props: { placement: 'page', class: 'ml-1' } }),
			)
	},
})
