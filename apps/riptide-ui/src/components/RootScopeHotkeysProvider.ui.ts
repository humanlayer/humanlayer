import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema, Stream } from 'effect'

import { appHotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

const RootScopeHotkeysProviderMessage = UiSchema.TaggedEnum({
	PressedCreateTabHotkey: {},
	PressedCloseTabHotkey: {},
	PressedSelectTabHotkey: { key: Schema.String },
})

export const RootScopeHotkeysProviderProps = Schema.Struct({
	// What `useHorizontalTabs()` returned: the hotkeys are declared only while the tab strip is available.
	isAvailable: Schema.Boolean,
	selectedTabId: Schema.NullOr(Schema.String),
	tabIds: Schema.Array(Schema.String),
})

// The horizontal tabs' actions of the context: the parent maps each to the provider's message of the same name.
export const RootScopeHotkeysProviderEvents = UiSchema.TaggedEnum({
	RequestedCreateTasksTab: {},
	RequestedSelectTab: { tabId: Schema.String },
	RequestedCloseTab: { tabId: Schema.String },
})

const rootHotkeyOptions = {
	scopes: [HOTKEY_SCOPES.ROOT],
	enableOnFormTags: true,
	enableOnContentEditable: true,
	preventDefault: true,
} as const

// Registers hotkeys at the root scope level. Draws nothing.
// Draw it as `RootScopeHotkeysProvider(h, { props: { isAvailable, selectedTabId, tabIds }, onEmit: { RequestedCreateTasksTab, RequestedSelectTab, RequestedCloseTab } })`.
export const RootScopeHotkeysProvider = Html.component({
	name: 'RootScopeHotkeysProvider',
	props: RootScopeHotkeysProviderProps,
	model: Schema.Struct({}),
	message: RootScopeHotkeysProviderMessage,
	events: RootScopeHotkeysProviderEvents,
}).make({
	init: ($) => $.set({}),
	update: {
		PressedCreateTabHotkey: ($) => $.emit(RootScopeHotkeysProviderEvents.RequestedCreateTasksTab()),
		PressedCloseTabHotkey: ($) =>
			$.props.selectedTabId === null
				? $.model
				: $.emit(RootScopeHotkeysProviderEvents.RequestedCloseTab({ tabId: $.props.selectedTabId })),
		PressedSelectTabHotkey: ($, { key }) => {
			const index = Number(key) - 1
			const tabId = Number.isInteger(index) ? $.props.tabIds[index] : undefined
			return tabId === undefined ? $.model : $.emit(RootScopeHotkeysProviderEvents.RequestedSelectTab({ tabId }))
		},
	},
	subscriptions: ({ props }) =>
		props.isAvailable
			? [
					Subscription.make(
						'create-tab',
						appHotkeyStream('mod+t', rootHotkeyOptions).pipe(
							Stream.map(() => RootScopeHotkeysProviderMessage.PressedCreateTabHotkey()),
						),
					),
					Subscription.make(
						'close-tab',
						appHotkeyStream('mod+w', rootHotkeyOptions).pipe(
							Stream.map(() => RootScopeHotkeysProviderMessage.PressedCloseTabHotkey()),
						),
					),
					Subscription.make(
						'select-tab',
						appHotkeyStream(
							'mod+1, mod+2, mod+3, mod+4, mod+5, mod+6, mod+7, mod+8, mod+9',
							rootHotkeyOptions,
						).pipe(
							Stream.map((press) =>
								RootScopeHotkeysProviderMessage.PressedSelectTabHotkey({ key: press.key }),
							),
						),
					),
				]
			: [],
	view: (h) => h.text(''),
})
