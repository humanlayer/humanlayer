import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Queue, Schema, Stream } from 'effect'
import { ArrowLeft } from 'lucide'

import {
	isSettingsSectionVisible,
	type SettingsSection,
	type SettingsVisibilityContext,
} from '@/components/settings/settings-sections'
import { readSettingsVisibilityContext, settingsVisibilityStream } from '@/components/settings/settings-sections.ui'
import { navigate, pathnameStream, readRouter } from '@/effect-ui/router.ui'
import { navigateBackFromSettings } from '@/lib/settings-navigation'
import { RovingKeys } from '@/minimalist/components/SettingsControls.ui'
import { isMinimalistDark, systemDarkStream } from '@/minimalist/lib/color-scheme.ui'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'

import { AddProjectPage } from './AddProjectPage.ui'
import {
	ArchivedSettingsPage,
	GeneralSettingsPage,
	GitSettingsPage,
	ProjectsOptInPage,
	ShortcutsSettingsPage,
} from './SettingsPages.ui'

type Slug =
	| 'git'
	| 'general'
	| 'agent'
	| 'keybindings'
	| 'daemons'
	| 'projects'
	| 'agent-sign-in'
	| 'personal-access-tokens'
	| 'billing'
	| 'experiments'
	| 'updates'
	| 'sync'
	| 'diagnostics'
	| 'users'
	| 'access-requests'
	| 'archived'

// The settings pages this layout draws itself, in place of the shared sections.
type NativePage = 'general' | 'shortcuts' | 'archived' | 'git'

type Page = { slug: Slug; label: string; section?: SettingsSection; native?: NativePage; also?: Slug[] }

/**
 * Fewer, plainer pages than the standard settings. Tips folds away; Sync,
 * Diagnostics and Updates share one About page because each is a line or two.
 */
const NAV: Array<{ label?: string; pages: Page[] }> = [
	{
		pages: [
			{ slug: 'general', label: 'General', native: 'general' },
			{ slug: 'agent', label: 'Agent defaults', section: 'agent' },
			{ slug: 'agent-sign-in', label: 'Agent sign-in', section: 'agent-sign-in' },
			{ slug: 'keybindings', label: 'Keyboard shortcuts', native: 'shortcuts' },
			{ slug: 'archived', label: 'Archived tasks', native: 'archived' },
		],
	},
	{
		label: 'Coding',
		pages: [
			{ slug: 'daemons', label: 'Hosts', section: 'daemons' },
			{ slug: 'projects', label: 'Projects', section: 'projects' },
			{ slug: 'git', label: 'Git', native: 'git' },
		],
	},
	{
		label: 'Account',
		pages: [
			{ slug: 'personal-access-tokens', label: 'Access tokens', section: 'personal-access-tokens' },
			{ slug: 'billing', label: 'Billing', section: 'billing' },
			{ slug: 'experiments', label: 'Experiments', section: 'experiments' },
			{ slug: 'updates', label: 'About', section: 'updates', also: ['sync', 'diagnostics'] },
		],
	},
	{
		label: 'Organization',
		pages: [
			{ slug: 'users', label: 'Members', section: 'users' },
			{ slug: 'access-requests', label: 'Access requests', section: 'access-requests' },
		],
	},
]

const PAGES = NAV.flatMap((group) => group.pages)

const ABOUT_TABS: Array<{ slug: Slug; label: string }> = [
	{ slug: 'updates', label: 'Version' },
	{ slug: 'sync', label: 'Sync' },
	{ slug: 'diagnostics', label: 'Diagnostics' },
]

type LinkClick = {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}

const isPlainLeftClick = (click: LinkClick) =>
	click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

const ThemePreferenceSchema = Schema.Literals(['system', 'light', 'dark'])

export const SettingsLayoutMessage = UiSchema.TaggedEnum({
	ChangedPathname: { pathname: Schema.String },
	ChangedVisibility: { visibility: opaque<SettingsVisibilityContext>() },
	ChangedSystemDark: { systemDark: Schema.Boolean },
	PressedEscape: {},
	ClickedBack: {},
	ClickedSettingsLink: { slug: Schema.String },
	RequestedThemePage: { theme: ThemePreferenceSchema },
	RequestedToastPage: { text: Schema.String },
})

const GoBackFromSettings = Command.make('app/minimalist/GoBackFromSettings', {}, () =>
	Effect.sync(() => navigateBackFromSettings(readRouter().history)).pipe(Effect.as(Component.noop)),
)

const GoToSettingsPage = Command.make(
	'app/minimalist/GoToSettingsPage',
	{ args: { slug: Schema.String } },
	({ slug }) => navigate({ href: `/settings/${slug}`, replace: true }).pipe(Effect.as(Component.noop)),
)

// Esc leaves settings, unless it was for something else: a field, a menu or a dialog that is open.
const settingsEscapeStream = (): Stream.Stream<void> =>
	Stream.callback<void>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const onKeyDown = (event: KeyboardEvent) => {
					if (event.key !== 'Escape' || event.defaultPrevented) {
						return
					}
					const { target } = event
					if (
						target instanceof Element &&
						target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')
					) {
						return
					}
					Queue.offerUnsafe(queue, undefined)
				}
				window.addEventListener('keydown', onKeyDown)
				return onKeyDown
			}),
			(onKeyDown) => Effect.sync(() => window.removeEventListener('keydown', onKeyDown)),
		),
	)

// A settings link as the router's `<Link replace>` draws it: the page you are on (or under) is active.
const SettingsLink = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly slug: string
		readonly pathname: string
		readonly className: string
		readonly onClick: (click: LinkClick) => Msg | undefined
	},
) => {
	const to = `/settings/${input.slug}`
	const active = input.pathname === to || input.pathname.startsWith(`${to}/`)
	return h.a
		.key(input.slug)
		.attr('href', readRouter().history.createHref(to))
		.class([input.className, active ? 'active' : ''].filter(Boolean).join(' '))
		.attr('data-status', active ? 'active' : undefined)
		.attr('aria-current', active ? 'page' : undefined)
		.on('click', input.onClick, { preventDefault: true })
}

/**
 * The settings pages in the minimalist interface: a nav of sections and the page for the one on screen. The shared
 * sections of the standard settings go in the `children` slot. Draw it under a `UiProvider`:
 *   SettingsLayout(h, { props: {}, slots: { children: [...] } })
 */
export const MinimalistSettingsLayout = Html.component({
	name: 'MinimalistSettingsLayout',
	props: Schema.Struct({}),
	model: Schema.Struct({
		pathname: Schema.String,
		visibility: opaque<SettingsVisibilityContext>(),
		systemDark: Schema.Boolean,
	}),
	message: SettingsLayoutMessage,
	events: UiSchema.TaggedEnum({}),
	slots: ['children'],
	reads: { ui: UiProvider },
}).make({
	init: () => ({
		pathname: readRouter().state.location.pathname,
		visibility: readSettingsVisibilityContext(),
		systemDark: false,
	}),
	update: {
		ChangedPathname: ($, { pathname }) => $.evolve({ pathname }),
		ChangedVisibility: ($, { visibility }) => $.evolve({ visibility }),
		ChangedSystemDark: ($, { systemDark }) => $.evolve({ systemDark }),
		PressedEscape: ($) => $.run(GoBackFromSettings.make({})),
		ClickedBack: ($) => $.run(GoBackFromSettings.make({})),
		ClickedSettingsLink: ($, { slug }) => $.run(GoToSettingsPage.make({ slug })),
		RequestedThemePage: ($, { theme }) => $.send(UiProvider, UiStateMessage.PickedTheme({ theme })),
		RequestedToastPage: ($, { text }) => $.send(UiProvider, UiStateMessage.ShowedToast({ text })),
	},
	subscriptions: () => [
		Subscription.make(
			'pathname',
			pathnameStream().pipe(Stream.map((pathname) => SettingsLayoutMessage.ChangedPathname({ pathname }))),
		),
		Subscription.make(
			'visibility',
			settingsVisibilityStream().pipe(
				Stream.map((visibility) => SettingsLayoutMessage.ChangedVisibility({ visibility })),
			),
		),
		Subscription.make(
			'system-dark',
			systemDarkStream().pipe(
				Stream.map((systemDark) => SettingsLayoutMessage.ChangedSystemDark({ systemDark })),
			),
		),
		Subscription.make(
			'escape',
			settingsEscapeStream().pipe(Stream.map(() => SettingsLayoutMessage.PressedEscape())),
		),
	],
	view: (h, { pathname, visibility, systemDark }) => {
		const { theme } = h.reads.ui
		const dark = isMinimalistDark(theme, systemDark)
		const slug = pathname.split('/')[2] ?? 'general'
		const page = PAGES.find((item) => {
			const also: readonly string[] | undefined = item.also
			return item.slug === slug || also?.includes(slug)
		})
		// Projects are central here, so the page always shows; without Projects V2 it offers to turn them on.
		const visible = (item: Page) =>
			!item.section || item.slug === 'projects' || isSettingsSectionVisible(item.section, visibility)
		const adding = page?.slug === 'projects' && pathname.endsWith('/new')
		const title = adding ? 'Add project' : (page?.label ?? 'Settings')
		const onToast = ({ text }: { readonly text: string }) => SettingsLayoutMessage.RequestedToastPage({ text })
		const nativePage = () => {
			if (page?.slug === 'projects' && !visibility.projectsV2Enabled) {
				return ProjectsOptInPage(h, { props: {}, onEmit: { RequestedToast: onToast } })
			}
			if (adding) {
				return AddProjectPage(h, { props: {}, onEmit: { RequestedToast: onToast } })
			}
			switch (page?.native) {
				case 'general':
					return GeneralSettingsPage(h, {
						props: { theme },
						onEmit: {
							RequestedTheme: ({ theme: next }) =>
								SettingsLayoutMessage.RequestedThemePage({ theme: next }),
							RequestedToast: onToast,
						},
					})
				case 'shortcuts':
					return ShortcutsSettingsPage(h, { props: {} })
				case 'archived':
					return ArchivedSettingsPage(h, { props: {}, onEmit: { RequestedToast: onToast } })
				case 'git':
					return GitSettingsPage(h, { props: {} })
				default:
					return undefined
			}
		}
		const native = nativePage()

		return h.div.class('app').children(
			h.aside
				.attrs({ 'aria-label': 'Settings sections' })
				.class('settings-nav')
				.children(
					h.nav.class('nav').children(
						h.button
							.attrs({ type: 'button' })
							.class('navlink back')
							.on('click', SettingsLayoutMessage.ClickedBack())
							.children(Icon(h, 'ArrowLeft', ArrowLeft, { class: 'i' }), 'Back to app'),
						NAV.map((group, index) => {
							const pages = group.pages.filter(visible)
							if (pages.length === 0) {
								return null
							}
							return h.div
								.key(group.label ?? String(index))
								.class('navgroup')
								.children(
									group.label ? h.div.class('section').children(group.label) : null,
									pages.map((item) =>
										SettingsLink(h, {
											slug: item.slug,
											pathname,
											className: page === item ? 'sel' : '',
											onClick: (click) =>
												isPlainLeftClick(click)
													? SettingsLayoutMessage.ClickedSettingsLink({ slug: item.slug })
													: undefined,
										}).children(item.label),
									),
								)
						}),
					),
				),
			h.div.class('settings-page').children(
				h.div.class('inner').children(
					h.h1.class('h1').children(title),
					page?.also
						? h.div
								.attrs({ role: 'tablist', 'aria-label': 'About' })
								.class('about-tabs')
								.onMount(RovingKeys())
								.children(
									ABOUT_TABS.map((tab) =>
										SettingsLink(h, {
											slug: tab.slug,
											pathname,
											className: slug === tab.slug ? 'on' : '',
											onClick: (click) =>
												isPlainLeftClick(click)
													? SettingsLayoutMessage.ClickedSettingsLink({ slug: tab.slug })
													: undefined,
										})
											.attrs({
												role: 'tab',
												'aria-selected': String(slug === tab.slug),
												tabindex: slug === tab.slug ? '0' : '-1',
											})
											.children(tab.label),
									),
								)
						: null,
					native ??
						// Shared sections read the standard theme tokens; pin them to the minimalist palette.
						h.div
							.attrs({ 'data-theme': dark ? 'framer-dark' : 'framer-light' })
							.class('minimalist-shared rounded-corners shared-settings')
							.children(h.slots.children),
				),
			),
		)
	},
})
