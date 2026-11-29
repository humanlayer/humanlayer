import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'

import {
	HorizontalTabsProvider,
	HorizontalTabsProviderMessage,
} from '@/components/horizontal-tabs/HorizontalTabsProvider.ui'
import { type AppHotkeyOptions, appHotkeyStream } from '@/effect-ui/hotkeys.ui'
import { hotkeysCatalog } from '@/hotkeysCatalog'
import { createMinimalistTab, minimalistTabLimitMessage } from '@/minimalist/lib/tabs.ui'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'

const TabShortcutKeysMessage = UiSchema.TaggedEnum({
	PressedNewTab: {},
	PressedCloseTab: {},
	PressedSelectTab: { code: Schema.String },
	PressedAdjacentTab: { direction: Schema.Literals([-1, 1]) },
	CompletedCreateTab: { outcome: Schema.Literals(['unavailable', 'created', 'full']) },
})

const CreateTab = Command.make(
	'app/minimalist/CreateTab',
	{ args: { isAvailable: Schema.Boolean } },
	({ isAvailable }) =>
		createMinimalistTab(isAvailable).pipe(
			Effect.map((outcome) => TabShortcutKeysMessage.CompletedCreateTab({ outcome })),
		),
)

const options = {
	enableOnFormTags: true,
	enableOnContentEditable: true,
	preventDefault: true,
	useKey: false,
	ignoreEventWhen: (event: KeyboardEvent) => event.defaultPrevented || event.isComposing || event.repeat,
} satisfies AppHotkeyOptions

const DIGIT_KEYS = 'mod+1,mod+2,mod+3,mod+4,mod+5,mod+6,mod+7,mod+8,mod+9'

// Physical names match Shift+[ / Shift+] even when event.key reports { / }.
const PREVIOUS_TAB_KEYS = hotkeysCatalog.global.shortcuts.previousHorizontalTab.reactHotkeys.replace('[', 'bracketleft')
const NEXT_TAB_KEYS = hotkeysCatalog.global.shortcuts.nextHorizontalTab.reactHotkeys.replace(']', 'bracketright')

// The shortcuts are declared only while the tabs are available: a key the provider cannot act on is left to the browser.
const TabShortcutKeys = Html.component({
	name: 'TabShortcutKeys',
	props: Schema.Struct({ isAvailable: Schema.Boolean }),
	model: Schema.Struct({}),
	message: TabShortcutKeysMessage,
	reads: { tabs: { owner: HorizontalTabsProvider, optional: true } },
}).make({
	init: () => ({}),
	update: {
		PressedNewTab: ($) => $.run(CreateTab.make({ isAvailable: $.props.isAvailable })),
		PressedCloseTab: ($) => {
			const selectedTabId = $.reads.tabs?.selectedTabId
			return selectedTabId
				? $.send(
						HorizontalTabsProvider,
						HorizontalTabsProviderMessage.RequestedCloseTab({ tabId: selectedTabId }),
					)
				: $.model
		},
		PressedSelectTab: ($, { code }) => {
			const digit = Number(code.match(/^Digit([1-9])$/)?.[1])
			const tab = $.reads.tabs?.tabs[digit - 1]
			return tab
				? $.send(HorizontalTabsProvider, HorizontalTabsProviderMessage.RequestedSelectTab({ tabId: tab.id }))
				: $.model
		},
		PressedAdjacentTab: ($, { direction }) =>
			$.send(HorizontalTabsProvider, HorizontalTabsProviderMessage.RequestedSelectAdjacentTab({ direction })),
		CompletedCreateTab: ($, { outcome }) =>
			outcome === 'full'
				? $.send(UiProvider, UiStateMessage.ShowedToast({ text: minimalistTabLimitMessage }))
				: $.model,
	},
	subscriptions: ({ props }) =>
		props.isAvailable
			? [
					Subscription.make(
						'new-tab',
						appHotkeyStream('mod+t', options).pipe(
							Stream.map(() => TabShortcutKeysMessage.PressedNewTab()),
						),
					),
					Subscription.make(
						'close-tab',
						appHotkeyStream('mod+w', options).pipe(
							Stream.map(() => TabShortcutKeysMessage.PressedCloseTab()),
						),
					),
					Subscription.make(
						'select-tab',
						appHotkeyStream(DIGIT_KEYS, options).pipe(
							Stream.map(({ code }) => TabShortcutKeysMessage.PressedSelectTab({ code })),
						),
					),
					Subscription.make(
						'previous-tab',
						appHotkeyStream(PREVIOUS_TAB_KEYS, options).pipe(
							Stream.map(() => TabShortcutKeysMessage.PressedAdjacentTab({ direction: -1 })),
						),
					),
					Subscription.make(
						'next-tab',
						appHotkeyStream(NEXT_TAB_KEYS, options).pipe(
							Stream.map(() => TabShortcutKeysMessage.PressedAdjacentTab({ direction: 1 })),
						),
					),
				]
			: [],
	view: (h) => h.text(''),
})

/**
 * These stay active in settings, composers and menus, even when focus is outside the app shell.
 * No scopes: a hotkey scoped to '*' only fires while '*' is active, and the standard UI's scope
 * boundaries replace it with their own, so switching interfaces in one window used to kill ⌘T.
 * Draw it below a `HorizontalTabsProvider` (with none above it the tabs are unavailable and it does nothing).
 */
export const TabShortcuts = Html.component({
	name: 'TabShortcuts',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
	reads: { tabs: { owner: HorizontalTabsProvider, optional: true } },
}).make({
	init: () => ({}),
	update: {},
	view: (h) => TabShortcutKeys(h, { props: { isAvailable: h.reads.tabs?.isAvailable === true } }),
})
