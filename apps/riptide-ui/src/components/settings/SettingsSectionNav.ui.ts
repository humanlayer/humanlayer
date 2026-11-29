import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'
import { ArrowLeft } from 'lucide'

import {
	isSettingsSection,
	isSettingsSectionVisible,
	SETTINGS_SECTION_GROUPS,
	SETTINGS_SECTION_LABELS,
	SETTINGS_SECTION_PATHS,
	type SettingsSection,
	type SettingsVisibilityContext,
} from '@/components/settings/settings-sections'
import { readSettingsVisibilityContext, settingsVisibilityStream } from '@/components/settings/settings-sections.ui'
import { hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { hrefOf, navigate, pathnameStream, readRouter } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { navigateBackFromSettings } from '@/lib/settings-navigation'
import { hasMacWindowControls } from '@/lib/tauri-chrome'

const JUMP_KEYS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']

export const SettingsSectionNavMessage = UiSchema.TaggedEnum({
	ChangedVisibility: { visibility: opaque<SettingsVisibilityContext>() },
	ChangedPathname: { pathname: Schema.String },
	PressedJumpKey: { key: Schema.String },
	ClickedBack: {},
	ClickedSection: { section: Schema.String },
	PreloadedSection: { section: Schema.String },
})

// `navigateBackFromSettings(router.history)`.
const GoBackFromSettings = Command.make('app/settings/GoBackFromSettings', { args: {} }, () =>
	Effect.sync(() => navigateBackFromSettings(readRouter().history)).pipe(Effect.as(Component.noop)),
)

// `navigateWithinSettings(navigate, section)`: no extra history entry.
const GoToSection = Command.make('app/settings/GoToSection', { args: { section: Schema.String } }, ({ section }) =>
	isSettingsSection(section)
		? navigate({ to: SETTINGS_SECTION_PATHS[section], replace: true }).pipe(Effect.as(Component.noop))
		: Effect.succeed(Component.noop),
)

// The router's `defaultPreload: 'intent'` on a `<Link>`: load the section's route when the pointer or focus arrives.
const PreloadSection = Command.make(
	'app/settings/PreloadSection',
	{ args: { section: Schema.String } },
	({ section }) =>
		isSettingsSection(section)
			? Effect.promise(() =>
					readRouter()
						.preloadRoute({ to: SETTINGS_SECTION_PATHS[section], replace: true })
						.then(
							() => undefined,
							() => undefined,
						),
				).pipe(Effect.as(Component.noop))
			: Effect.succeed(Component.noop),
)

// Visible sections in display (top-to-bottom) order. The jump-number shown next to each item and the digit hotkeys
// both index into this list, so they stay in sync even as gated sections appear or disappear.
const visibleSectionsOf = (visibility: SettingsVisibilityContext): SettingsSection[] => {
	const { roles, billingPreviewEnabled, projectsV2Enabled } = visibility
	return SETTINGS_SECTION_GROUPS.flatMap((group) =>
		group.sections.filter((section) =>
			isSettingsSectionVisible(section, { roles, billingPreviewEnabled, projectsV2Enabled }),
		),
	)
}

const isPlainLeftClick = (click: {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}) => click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

const SettingsSectionNavDef = Html.component({
	name: 'SettingsSectionNav',
	props: Schema.Struct({}),
	model: Schema.Struct({ visibility: opaque<SettingsVisibilityContext>(), pathname: Schema.String }),
	message: SettingsSectionNavMessage,
	restore: false,
})

/**
 * The settings section-nav sidebar that replaces the task tree while settings
 * routes are active. Renders the grouped section list with the active section
 * highlighted, hides conditional sections (and empty group headers), shows a
 * jump-number for the first ten items (0–9), and offers a "Back to app"
 * affordance. The column sizes to its own content rather than being
 * resizable/collapsible.
 *
 * `SettingsSectionNav(h, { props: {} })`.
 */
export const SettingsSectionNav = SettingsSectionNavDef.make({
	init: () => ({
		visibility: readSettingsVisibilityContext(),
		pathname: readRouter().state.location.pathname,
	}),
	update: {
		ChangedVisibility: ($, { visibility }) => $.evolve({ visibility }),
		ChangedPathname: ($, { pathname }) => $.evolve({ pathname }),
		// 0–9 jump straight to the matching visible section.
		PressedJumpKey: ($, { key }) => {
			const section = visibleSectionsOf($.model.visibility)[Number(key)]
			return section === undefined ? $.model : $.run(GoToSection.make({ section }))
		},
		ClickedBack: ($) => $.run(GoBackFromSettings.make({})),
		ClickedSection: ($, { section }) => $.run(GoToSection.make({ section })),
		PreloadedSection: ($, { section }) => $.run(PreloadSection.make({ section })),
	},
	subscriptions: () => [
		Subscription.make(
			'visibility',
			settingsVisibilityStream().pipe(
				Stream.map((visibility) => SettingsSectionNavMessage.ChangedVisibility({ visibility })),
			),
		),
		Subscription.make(
			'pathname',
			pathnameStream().pipe(Stream.map((pathname) => SettingsSectionNavMessage.ChangedPathname({ pathname }))),
		),
		// Leaving `enableOnFormTags` at its default keeps these from firing while typing in a settings field.
		Subscription.make(
			'jump-hotkeys',
			hotkeyStream(JUMP_KEYS, { scopes: [HOTKEY_SCOPES.SETTINGS], preventDefault: true }).pipe(
				Stream.map(({ key }) => SettingsSectionNavMessage.PressedJumpKey({ key })),
			),
		),
	],
	view: (h, model) => {
		const { visibility, pathname } = model
		const isActive = (section: SettingsSection) =>
			pathname === SETTINGS_SECTION_PATHS[section] || pathname.startsWith(`${SETTINGS_SECTION_PATHS[section]}/`)

		// Sections past the tenth get no number: a two-digit jump key makes no sense.
		const sectionNumbers = new Map<SettingsSection, number>()
		visibleSectionsOf(visibility)
			.slice(0, 10)
			.forEach((section, index) => sectionNumbers.set(section, index))

		return h.div
			.class(
				'flex h-full min-h-0 w-fit flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground',
			)
			.children(
				h.div
					.attr('data-tauri-drag-region', 'true')
					.class(
						cn(
							'flex h-12 shrink-0 items-center border-b border-sidebar-border px-4',
							hasMacWindowControls() && 'pl-22',
						),
					)
					.children(
						Button(h, {
							type: 'button',
							variant: 'secondary',
							size: 'sm',
							class: 'w-full justify-between gap-3',
						})
							.on('click', SettingsSectionNavMessage.ClickedBack())
							.children(
								h.span
									.class('flex items-center gap-2 whitespace-nowrap')
									.children(Icon(h, 'ArrowLeft', ArrowLeft, { class: 'h-3.5 w-3.5' }), 'Back to app'),
								KeyboardShortcut(h, { size: 'xs' }).children('ESC'),
							),
					),
				h.div
					.class('shrink-0 px-4 py-3 text-xs font-semibold uppercase tracking-[0.13em] text-accent')
					.children('Settings'),
				h.nav.class('flex-1 overflow-y-auto').children(
					SETTINGS_SECTION_GROUPS.map((group) => {
						const groupSections = group.sections.filter((section) =>
							isSettingsSectionVisible(section, visibility),
						)
						if (groupSections.length === 0) {
							return undefined
						}

						return h.div
							.key(group.label ?? 'top')
							.class('py-1.5 [&+&]:border-t [&+&]:border-sidebar-border')
							.children(
								group.label
									? h.div
											.class(
												'px-4 py-1.5 text-[10px] uppercase tracking-[0.14em] text-muted-foreground',
											)
											.children(group.label)
									: undefined,
								groupSections.map((section) => {
									const active = isActive(section)
									const number = sectionNumbers.get(section)
									return h.a
										.key(section)
										.attr('href', hrefOf({ to: SETTINGS_SECTION_PATHS[section], replace: true }))
										.class(
											cn(
												'flex items-center justify-between gap-6 border-l-2 border-transparent px-4 py-1.5 text-xs uppercase tracking-[0.07em] whitespace-nowrap transition-colors',
												active
													? 'border-l-[var(--terminal-accent)] bg-sidebar-accent font-semibold text-accent'
													: 'text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground',
												// The router's `<Link>` adds these to the active link.
												active && 'active',
											),
										)
										.attr('aria-current', active ? 'page' : undefined)
										.attr('data-status', active ? 'active' : undefined)
										.on(
											'click',
											(click) =>
												isPlainLeftClick(click)
													? SettingsSectionNavMessage.ClickedSection({ section })
													: undefined,
											{ preventDefault: true },
										)
										.on('mouseenter', SettingsSectionNavMessage.PreloadedSection({ section }))
										.on('focus', SettingsSectionNavMessage.PreloadedSection({ section }))
										.children(
											h.span.children(SETTINGS_SECTION_LABELS[section]),
											number === undefined
												? undefined
												: KeyboardShortcut(h, { size: 'xs' }).children(String(number)),
										)
								}),
							)
					}),
				),
			)
	},
})
