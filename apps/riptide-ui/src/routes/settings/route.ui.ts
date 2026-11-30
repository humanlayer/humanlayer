import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'

import { AppShell } from '@/components/app/AppShell.ui'
import {
	getSettingsSectionTitle,
	isSettingsSection,
	shouldSuppressSettingsSectionTitle,
} from '@/components/settings/settings-sections'
import { SettingsSectionNav } from '@/components/settings/SettingsSectionNav.ui'
import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { pathnameStream, readRouter } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { minimalistLayoutOf, minimalistLayoutStream } from '@/hooks/use-minimalist-layout.ui'
import { navigateBackFromSettings } from '@/lib/settings-navigation'
import { cn } from '@/lib/utils'
import { MinimalistSettingsLayout } from '@/minimalist/components/SettingsLayout.ui'

// Esc leaves settings and returns to the app, mirroring the modal dismissal it replaces. It routes through the same helper
// as the sidebar "Back to app" button so both exits share one destination.
const LeaveSettings = Command.make('app/settings/LeaveSettings', {}, () =>
	Effect.sync(() => navigateBackFromSettings(readRouter().history)).pipe(Effect.as(Component.noop)),
)

const StandardSettingsLayoutMessage = UiSchema.TaggedEnum({
	ChangedPathname: { pathname: Schema.String },
	PressedEscape: {},
})

const StandardSettingsLayout = Html.component({
	name: 'StandardSettingsLayout',
	props: Schema.Struct({}),
	model: Schema.Struct({ pathname: Schema.String }),
	message: StandardSettingsLayoutMessage,
	slots: ['outlet'],
	restore: false,
}).make({
	init: () => ({ pathname: readRouter().state.location.pathname }),
	update: {
		ChangedPathname: ($, { pathname }) => $.evolve({ pathname }),
		PressedEscape: ($) => $.run(LeaveSettings.make()),
	},
	subscriptions: ({ model }) => {
		const creatingProject = model.pathname === '/settings/projects/new'
		return [
			Subscription.make(
				'pathname',
				pathnameStream().pipe(
					Stream.map((pathname) => StandardSettingsLayoutMessage.ChangedPathname({ pathname })),
				),
			),
			// Scoped to SETTINGS so it only fires while a settings route is mounted.
			!creatingProject &&
				Subscription.make(
					'escape',
					hotkeyStream('Escape', {
						scopes: [HOTKEY_SCOPES.SETTINGS],
						enableOnFormTags: true,
						enableOnContentEditable: true,
						preventDefault: true,
					}).pipe(Stream.map(() => StandardSettingsLayoutMessage.PressedEscape())),
				),
			Subscription.make(
				'scope',
				[creatingProject ? HOTKEY_SCOPES.PROJECT_CREATE_PAGE : HOTKEY_SCOPES.SETTINGS],
				([scope]) => hotkeyScopeStream({ scope, componentName: 'SettingsLayout' }),
			),
		]
	},
	view: (h, { pathname }) => {
		const creatingProject = pathname === '/settings/projects/new'

		// Page title mirrors the active section's breadcrumb label.
		const section = pathname.split('/').filter(Boolean)[1]
		const suppressTitle = shouldSuppressSettingsSectionTitle(section)
		let title = 'Settings'
		if (creatingProject) {
			title = 'New project'
		} else if (isSettingsSection(section)) {
			title = getSettingsSectionTitle(section)
		}

		// Most sections are a single comfortable-width column. General lays its groups out as two side-by-side columns, so it
		// opts out of the shared max-width and manages its own responsive width internally. Projects lists repository rows
		// with long identities and inline actions, so it gets a wider column.
		let maxWidthClass = 'max-w-3xl'
		if (creatingProject) {
			maxWidthClass = 'w-full max-w-6xl'
		} else if (section === 'general') {
			maxWidthClass = 'max-w-none'
		} else if (section === 'projects' || section === 'access-requests' || section === 'users') {
			maxWidthClass = 'max-w-5xl'
		}

		return h.div.class('flex flex-col grow min-h-0').children(
			AppShell(h, {
				props: { resizableSidebar: false },
				onEmit: { ResizedSidebar: () => undefined, HandledSidebarCommand: () => undefined },
				slots: {
					sidebar: SettingsSectionNav(h, { props: {} }),
					children: h.div
						.class('h-full overflow-y-auto')
						.children(
							h.div
								.class(cn('px-8 pt-6 pb-12', maxWidthClass))
								.children(
									!suppressTitle
										? h.h1
												.class(
													cn(
														'font-mono text-lg font-semibold tracking-tight text-foreground',
														creatingProject ? 'mb-2' : 'mb-6',
													),
												)
												.children(title)
										: null,
									h.slots.outlet,
								),
						),
				},
			}),
		)
	},
})

const SettingsLayoutMessage = UiSchema.TaggedEnum({
	ChangedMinimalistLayout: { minimalist: Schema.Boolean },
})

// The layout of the `/settings` routes: the minimalist settings pages, or the standard shell with the section nav. Draw it
// as `SettingsLayout(h, { props: {}, slots: { outlet: page } })` where the router bridge is published, under a
// `UiProvider` in the minimalist layout.
export const SettingsLayout = Html.component({
	name: 'SettingsLayout',
	props: Schema.Struct({}),
	model: Schema.Struct({ minimalist: Schema.Boolean }),
	message: SettingsLayoutMessage,
	slots: ['outlet'],
	restore: false,
}).make({
	init: () => ({
		minimalist: minimalistLayoutOf(useSettingsStore.getState().minimalistUiEnabled, readRouter().state.location),
	}),
	update: {
		ChangedMinimalistLayout: ($, { minimalist }) => $.evolve({ minimalist }),
	},
	subscriptions: () => [
		Subscription.make(
			'minimalist',
			minimalistLayoutStream().pipe(
				Stream.map((minimalist) => SettingsLayoutMessage.ChangedMinimalistLayout({ minimalist })),
			),
		),
	],
	view: (h, { minimalist }) =>
		minimalist
			? MinimalistSettingsLayout(h, { props: {}, slots: { children: [h.slots.outlet] } })
			: StandardSettingsLayout(h, { props: {}, slots: { outlet: h.slots.outlet } }),
})
