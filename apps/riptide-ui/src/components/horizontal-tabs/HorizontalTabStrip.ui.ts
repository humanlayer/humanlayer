import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import {
	renderSessionStatusIndicator,
	renderTaskStatusIndicator,
	UnreadBullet,
} from '@humanlayer/ui/components/sidebar/status-indicators.ui'
import { Tabs, TabsList, TabsRoot, TabsTrigger, type TabsParts } from '@humanlayer/ui/components/tabs.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { AppWindow, FileText, FolderArchive, FolderKanban, Layers, List, Settings, X } from 'lucide'

import { WiredNotificationBell } from '@/components/notifications/WiredNotificationBell.ui'
import type { NavigationPageIcon } from '@/lib/navigation-page-metadata'
import { hasMacWindowControls } from '@/lib/tauri-chrome'
import { cn, isTauri } from '@/lib/utils'

import {
	getHorizontalTabPresentation,
	type HorizontalTabIndicator,
	type HorizontalTabPresentation,
} from './horizontalTabPresentation'
import { HorizontalTabsProvider, HorizontalTabsProviderMessage } from './HorizontalTabsProvider.ui'
import { NewHorizontalTabButton } from './NewHorizontalTabButton.ui'
import { horizontalTabPresentationStream } from './useHorizontalTabPresentation.ui'
import { TrackTabWindowDrag } from './useTabWindowDrag.ui'

// `NAVIGATION_PAGE_METADATA`'s icons by `icon` (the first entry with that `icon`), as lucide's data.
const TAB_ICONS = {
	tasks: ['FolderKanban', FolderKanban],
	session: ['List', List],
	draft: ['FileText', FileText],
	'context-shards': ['Layers', Layers],
	settings: ['Settings', Settings],
	archive: ['FolderArchive', FolderArchive],
	page: ['AppWindow', AppWindow],
} as const satisfies Record<NavigationPageIcon, readonly [string, unknown]>

const HorizontalTabIndicatorView = <Msg>(h: Html.H<Msg>, indicator: HorizontalTabIndicator) => {
	switch (indicator.kind) {
		case 'task-status':
			return h.span
				.class('flex size-2.5 shrink-0 items-center justify-center')
				.children(renderTaskStatusIndicator(h, indicator.status))
		case 'session-status':
			return h.span
				.class('flex size-2.5 shrink-0 items-center justify-center')
				.children(renderSessionStatusIndicator(h, indicator.status))
		case 'unread':
			return h.span.class('flex size-2.5 shrink-0 items-center justify-center').children(UnreadBullet(h))
		case 'none':
			return null
	}
}

const HorizontalTabIconView = <Msg>(h: Html.H<Msg>, icon: HorizontalTabPresentation['icon']) => {
	const [name, node] = TAB_ICONS[icon]
	return Icon(h, name, node, { class: 'size-3 shrink-0 text-muted-foreground' })
}

// `onMouseDown`'s microtask: Tauri cancels the browser's default focus. Restore it after the tab's own selection commits,
// so keyboard tab navigation still works.
const RestoreTriggerFocus = Command.make(
	'app/horizontal-tabs/RestoreTriggerFocus',
	{ args: { tabId: Schema.String } },
	({ tabId }) =>
		Effect.sync(() => {
			queueMicrotask(() => {
				const trigger = document.querySelector(`[data-horizontal-tab-trigger="${CSS.escape(tabId)}"]`)
				if (trigger instanceof HTMLElement && trigger.isConnected) {
					trigger.focus({ preventScroll: true })
				}
			})
		}).pipe(Effect.as(Component.noop)),
)

const HorizontalTabStripItemMessage = UiSchema.TaggedEnum({
	ChangedPresentation: { presentation: opaque<HorizontalTabPresentation>() },
	PressedTabTrigger: {},
	ClickedClose: {},
})

// One tab of the strip, drawn in the strip's `Tabs` closure: `tabs` is what that closure was given. Give each one its
// tab's `key`: `HorizontalTabStripItem(h, { key: tab.id, props: { tab, index, isSelected, tabs } })`.
const HorizontalTabStripItem = Html.component({
	name: 'HorizontalTabStripItem',
	props: Schema.Struct({
		tab: Schema.Struct({ id: Schema.String, href: Schema.String }),
		index: Schema.Number,
		isSelected: Schema.Boolean,
		tabs: opaque<TabsParts>(),
	}),
	model: Schema.Struct({ presentation: opaque<HorizontalTabPresentation>() }),
	message: HorizontalTabStripItemMessage,
	restore: false,
}).make({
	init: ({ props }) => ({ presentation: getHorizontalTabPresentation({ href: props.tab.href }) }),
	update: {
		ChangedPresentation: ($, { presentation }) => $.evolve({ presentation }),
		PressedTabTrigger: ($) => $.run(RestoreTriggerFocus.make({ tabId: $.props.tab.id })),
		ClickedClose: ($) =>
			$.send(HorizontalTabsProvider, HorizontalTabsProviderMessage.RequestedCloseTab({ tabId: $.props.tab.id })),
	},
	subscriptions: ({ props }) => [
		Subscription.make('presentation', [props.tab.href], ([href]) =>
			horizontalTabPresentationStream(href).pipe(
				Stream.map((presentation) => HorizontalTabStripItemMessage.ChangedPresentation({ presentation })),
			),
		),
	],
	view: (h, { presentation }) => {
		const { tab, index, isSelected, tabs } = h.props
		return h.div
			.class(
				cn(
					'group relative flex h-full min-w-0 flex-1 items-stretch hover:bg-sidebar-accent/40',
					isSelected && 'bg-sidebar-accent/70',
				),
			)
			.children(
				TabsTrigger(h, tabs, {
					value: tab.id,
					class: 'z-10 min-w-0 flex-1 select-none justify-start gap-1 border-b-0 px-1.5 text-left text-[10px] tracking-normal normal-case data-[state=active]:border-b-0 data-[state=active]:bg-transparent',
				})
					// Tauri stops at interactive elements unless the trigger itself opts in.
					.attrs({
						'data-tauri-drag-region': 'deep',
						'data-horizontal-tab-trigger': tab.id,
						'aria-label': `${presentation.label} workspace tab`,
					})
					.onMount(TrackTabWindowDrag())
					.on('mousedown', ({ button, ctrl }) =>
						isTauri() && button === 0 && !ctrl
							? HorizontalTabStripItemMessage.PressedTabTrigger()
							: undefined,
					)
					.children(
						HorizontalTabIndicatorView(h, presentation.indicator),
						HorizontalTabIconView(h, presentation.icon),
						Tooltip(h, {
							props: {},
							view: (tooltip) =>
								TooltipSpanTrigger(tooltip, h.span.class('min-w-0 flex-1 truncate')).children(
									presentation.label,
									TooltipContent(h, tooltip, { children: [presentation.label] }),
								),
						}),
						KeyboardShortcut(h, { size: 'xs', class: 'shrink-0 text-[9px]!' }).children(`⌘${index + 1}`),
					),
				Button(h, {
					type: 'button',
					variant: 'ghost',
					size: 'xs',
					class: 'z-10 mr-0.5 size-5 shrink-0 self-center border-transparent p-0 text-muted-foreground/70 hover:bg-transparent hover:border-transparent hover:text-foreground',
				})
					.attrs({
						'aria-label': `Close ${presentation.label}`,
						title: `Close ${presentation.label}`,
					})
					.on('click', HorizontalTabStripItemMessage.ClickedClose())
					.children(Icon(h, 'X', X, { class: 'size-3' })),
				isSelected
					? h.span
							.attr('aria-hidden', 'true')
							.class('pointer-events-none absolute inset-x-0 bottom-0 z-20 h-0.5 bg-primary')
					: null,
			)
	},
})

const HorizontalTabStripMessage = UiSchema.TaggedEnum({
	RequestedSelectTabInStrip: { tabId: Schema.String },
})

// The strip of workspace tabs, drawn while there are two or more. It reads the nearest `HorizontalTabsProvider`; with
// none, or one with a single tab, it draws nothing. Draw it as `HorizontalTabStrip(h, { props: {} })` below the provider.
export const HorizontalTabStrip = Html.component({
	name: 'HorizontalTabStrip',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: HorizontalTabStripMessage,
	reads: { tabs: { owner: HorizontalTabsProvider, optional: true } },
}).make({
	init: () => ({}),
	update: {
		RequestedSelectTabInStrip: ($, { tabId }) =>
			$.send(HorizontalTabsProvider, HorizontalTabsProviderMessage.RequestedSelectTab({ tabId })),
	},
	view: (h) => {
		const state = h.reads.tabs
		if (state === undefined || state.tabs.length <= 1 || !state.selectedTabId) {
			return h.text('')
		}
		const { selectedTabId, tabs } = state
		return Tabs(h, {
			props: { value: selectedTabId, variant: 'underline', tabs: tabs.map((tab) => ({ value: tab.id })) },
			onEmit: { Selected: ({ value }) => HorizontalTabStripMessage.RequestedSelectTabInStrip({ tabId: value }) },
			view: (tabsParts) =>
				TabsRoot(h, tabsParts, { class: 'h-8 shrink-0 gap-0' })
					.attr('data-tauri-drag-region', 'true')
					.children(
						TabsList(h, tabsParts, {
							variant: 'underline',
							class: cn(
								'h-8 w-full min-w-0 gap-0 overflow-hidden border-b border-sidebar-border bg-sidebar',
								hasMacWindowControls() && 'pl-19',
							),
						})
							.attrs({ 'aria-label': 'Open workspaces', 'data-tauri-drag-region': 'deep' })
							.children(
								tabs.map((tab, index) =>
									HorizontalTabStripItem(h, {
										key: tab.id,
										props: { tab, index, isSelected: tab.id === selectedTabId, tabs: tabsParts },
									}),
								),
								NewHorizontalTabButton(h, { props: { class: 'mx-1 self-center' } }),
								WiredNotificationBell(h, {
									props: { placement: 'tab-strip', class: 'mr-2 self-center' },
								}),
							),
					),
		})
	},
})
