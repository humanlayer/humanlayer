import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html, HtmlCommand } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { Plus, X } from 'lucide'

import {
	getHorizontalTabPresentation,
	type HorizontalTabPresentation,
} from '@/components/horizontal-tabs/horizontalTabPresentation'
import {
	HorizontalTabsProvider,
	HorizontalTabsProviderMessage,
} from '@/components/horizontal-tabs/HorizontalTabsProvider.ui'
import { horizontalTabPresentationStream } from '@/components/horizontal-tabs/useHorizontalTabPresentation.ui'
import { TrackTabWindowDrag } from '@/components/horizontal-tabs/useTabWindowDrag.ui'
import { isApplePlatform } from '@/hooks/hotkeys/platform-hotkeys'
import { hasMacWindowControls } from '@/lib/tauri-chrome'
import { isTauri } from '@/lib/utils'
import { RovingKeys } from '@/minimalist/components/SettingsControls.ui'
import { shortcutHint } from '@/minimalist/lib/shortcuts'
import { createMinimalistTab, minimalistTabLimitMessage } from '@/minimalist/lib/tabs.ui'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'

function tabPageLabel(href: string, fallback: string): string {
	const pathname = new URL(href, 'https://humanlayer.local').pathname
	if (pathname === '/') {
		return 'New task'
	}
	if (pathname === '/artifacts') {
		return 'Artifacts'
	}
	if (pathname === '/pull-requests') {
		return 'Pull requests'
	}
	return fallback
}

const TabButton = Html.ref('MinimalistTabStrip.tab', 'button')

// The focus command has nothing to report: the button is either there to take focus or it is gone.
const silent = () => Component.noop

const TabItemMessage = UiSchema.TaggedEnum({
	ChangedPresentation: { presentation: opaque<HorizontalTabPresentation>() },
	PressedTab: {},
	ClickedTab: {},
	ClickedClose: {},
})

/**
 * One tab of the strip. Draw it under the strip's `HorizontalTabsProvider`; give each one its tab's `key`:
 *   TabItem(h, { key: tab.id, props: { id, href, index, selected } })
 */
const TabItem = Html.component({
	name: 'MinimalistTabItem',
	props: Schema.Struct({ id: Schema.String, href: Schema.String, index: Schema.Number, selected: Schema.Boolean }),
	model: Schema.Struct({ presentation: opaque<HorizontalTabPresentation>() }),
	message: TabItemMessage,
	events: UiSchema.TaggedEnum({}),
	reads: { tabs: { owner: HorizontalTabsProvider, optional: true } },
}).make({
	init: ({ props }) => ({ presentation: getHorizontalTabPresentation({ href: props.href }) }),
	update: {
		ChangedPresentation: ($, { presentation }) => $.evolve({ presentation }),
		// Native dragging can consume the click, so the tab is selected before it starts, and keeps focus.
		PressedTab: ($) =>
			$.send(HorizontalTabsProvider, HorizontalTabsProviderMessage.RequestedSelectTab({ tabId: $.props.id })).run(
				HtmlCommand.focus(TabButton, silent, { preventScroll: true }),
			),
		ClickedTab: ($) =>
			$.send(HorizontalTabsProvider, HorizontalTabsProviderMessage.RequestedSelectTab({ tabId: $.props.id })),
		ClickedClose: ($) =>
			$.send(HorizontalTabsProvider, HorizontalTabsProviderMessage.RequestedCloseTab({ tabId: $.props.id })),
	},
	subscriptions: ({ props }) => [
		Subscription.make('presentation', [props.href], ([href]) =>
			horizontalTabPresentationStream(href).pipe(
				Stream.map((presentation) => TabItemMessage.ChangedPresentation({ presentation })),
			),
		),
	],
	view: (h, { presentation }) => {
		const { href, index, selected } = h.props
		const label = tabPageLabel(href, presentation.label)
		const tabCount = h.reads.tabs?.tabs.length ?? 0
		return h.div.class(`top-tab${selected ? ' sel' : ''}`).children(
			h.button
				.ref(TabButton)
				.attrs({
					type: 'button',
					role: 'tab',
					'aria-selected': String(selected),
					'aria-label': label,
					tabindex: selected ? '0' : '-1',
					'data-tauri-drag-region': 'deep',
					title: label,
				})
				.onMount(TrackTabWindowDrag())
				.on('mousedown', ({ button, ctrl }) =>
					isTauri() && button === 0 && !ctrl ? TabItemMessage.PressedTab() : undefined,
				)
				.on('click', TabItemMessage.ClickedTab())
				.children(
					h.span.class('ell').children(label),
					h.span.class('kbd').children(isApplePlatform() ? '⌘' : 'Ctrl+', String(index + 1)),
				),
			h.button
				.attrs({
					type: 'button',
					'aria-label': `Close ${label} tab`,
					title: 'Close tab',
				})
				.class('iconbtn top-tab-close')
				.disabled(tabCount <= 1)
				.on('click', TabItemMessage.ClickedClose())
				.children(Icon(h, 'X', X, { class: 'i xs' })),
		)
	},
})

const TabStripMessage = UiSchema.TaggedEnum({
	ClickedCreateTab: {},
	CompletedCreateTab: { outcome: Schema.Literals(['unavailable', 'created', 'full']) },
})

const CreateTab = Command.make(
	'app/minimalist/CreateTabFromStrip',
	{ args: { isAvailable: Schema.Boolean } },
	({ isAvailable }) =>
		createMinimalistTab(isAvailable).pipe(Effect.map((outcome) => TabStripMessage.CompletedCreateTab({ outcome }))),
)

/**
 * Separate minimalist chrome over the shared desktop tab state. Browser tabs remain browser-owned.
 * Draw it under the app's `HorizontalTabsProvider` and `UiProvider`; with no provider it draws nothing:
 *   TabStrip(h, { props: {} })
 */
export const TabStrip = Html.component({
	name: 'MinimalistTabStrip',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: TabStripMessage,
	events: UiSchema.TaggedEnum({}),
	reads: { tabs: { owner: HorizontalTabsProvider, optional: true } },
}).make({
	init: () => ({}),
	update: {
		ClickedCreateTab: ($) => $.run(CreateTab.make({ isAvailable: $.reads.tabs?.isAvailable === true })),
		CompletedCreateTab: ($, { outcome }) =>
			outcome === 'full'
				? $.send(UiProvider, UiStateMessage.ShowedToast({ text: minimalistTabLimitMessage }))
				: $.model,
	},
	view: (h) => {
		const tabs = h.reads.tabs
		if (tabs === undefined || !tabs.isAvailable) {
			return h.text('')
		}
		return h.div
			.class(`top-tabs${hasMacWindowControls() ? ' window-controls' : ''}`)
			.attr('data-tauri-drag-region', 'true')
			.children(
				h.div
					.attrs({ role: 'tablist', 'aria-label': 'Open tabs' })
					.class('top-tab-list')
					.onMount(RovingKeys())
					.children(
						tabs.tabs.map((tab, index) =>
							TabItem(h, {
								key: tab.id,
								props: { id: tab.id, href: tab.href, index, selected: tab.id === tabs.selectedTabId },
							}),
						),
					),
				h.button
					.attrs({
						type: 'button',
						'aria-label': 'Create tab',
						title: `Create tab (${isApplePlatform() ? shortcutHint('new-tab') : 'Ctrl+T'})`,
					})
					.class('iconbtn')
					.disabled(!tabs.canCreateTab)
					.on('click', TabStripMessage.ClickedCreateTab())
					.children(Icon(h, 'Plus', Plus, { class: 'i' })),
			)
	},
})
