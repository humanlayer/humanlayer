import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleRoot,
	CollapsibleTrigger,
} from '@humanlayer/ui/components/collapsible.ui'
import { HotkeyHelpModal as UiHotkeyHelpModal } from '@humanlayer/ui/components/hotkey-help-modal.ui'
import {
	initialPlaygroundState,
	type PlaygroundAction,
	type PlaygroundState,
	playgroundConsumesEscape,
	playgroundReducer,
} from '@humanlayer/ui/components/hotkey-playground'
import { HotkeyPlaygroundFrame, PlaygroundControls } from '@humanlayer/ui/components/hotkey-playground.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { ChevronDown, ChevronRight } from 'lucide'

import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { useHotkeyHelpStore } from '@/hooks/stores/hotkeyHelpStore'
import { playgroundEscapeStream, playgroundKeyStream } from '@/hooks/useHotkeyPlayground.ui'
import { keybindingDisplaysStream, readKeybindingDisplays } from '@/hooks/useKeybindingDisplays.ui'
import { buildHotkeyHelpGroups, type KeybindingDisplays, shortcutPlatform } from '@/hotkeysCatalog'
import { HOTKEYS_PLAYGROUND_COLLAPSED_KEY } from '@/lib/preferences'
import { isDesktop } from '@/lib/utils'

// `useLocalStorage<boolean>` (@uidotdev/usehooks) keeps JSON under the key and tells every reader with a window `storage` event; so does this, which keeps both worlds in step.
const readStoredJson = (key: string): string | null => window.localStorage.getItem(key)

const writeStoredJson = (key: string, value: unknown) => {
	const stringified = JSON.stringify(value)
	window.localStorage.setItem(key, stringified)
	window.dispatchEvent(new StorageEvent('storage', { key, newValue: stringified }))
}

const storedJsonStream = (key: string): Stream.Stream<string | null> =>
	storeStream({
		subscribe: (changed) => {
			window.addEventListener('storage', changed)
			return () => window.removeEventListener('storage', changed)
		},
		read: () => readStoredJson(key),
	})

// An unreadable value is the hook's initial value, `false`.
const collapsedOf = (raw: string | null): boolean => {
	if (raw === null) {
		return false
	}
	try {
		const parsed: unknown = JSON.parse(raw)
		return parsed === true
	} catch {
		return false
	}
}

const HotkeyHelpModalMessage = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	ChangedCollapsed: { collapsed: Schema.Boolean },
	ChangedKeybindingDisplays: { displays: opaque<KeybindingDisplays>() },
	PressedPlaygroundKey: { action: opaque<PlaygroundAction>() },
	PressedPlaygroundEscape: {},
	RequestedOpenHotkeyHelp: {},
	RequestedCloseHotkeyHelp: {},
	ToggledPlayground: { open: Schema.Boolean },
})

// `useHotkeyHelpStore.getState().setOpen(open)`.
const SetHotkeyHelpOpen = Command.make(
	'app/hotkey-help/SetHotkeyHelpOpen',
	{ args: { open: Schema.Boolean } },
	({ open }) => Effect.sync(() => useHotkeyHelpStore.getState().setOpen(open)).pipe(Effect.as(Component.noop)),
)

const WritePlaygroundCollapsed = Command.make(
	'app/hotkey-help/WritePlaygroundCollapsed',
	{ args: { collapsed: Schema.Boolean } },
	({ collapsed }) =>
		Effect.sync(() => writeStoredJson(HOTKEYS_PLAYGROUND_COLLAPSED_KEY, collapsed)).pipe(Effect.as(Component.noop)),
)

// What `useLocalStorage` did on mount: write the default for a key nothing stored yet.
const EnsurePlaygroundCollapsed = Command.make('app/hotkey-help/EnsurePlaygroundCollapsed', { args: {} }, () =>
	Effect.sync(() => {
		if (readStoredJson(HOTKEYS_PLAYGROUND_COLLAPSED_KEY) === null) {
			writeStoredJson(HOTKEYS_PLAYGROUND_COLLAPSED_KEY, false)
		}
	}).pipe(Effect.as(Component.noop)),
)

const resetPlayground = (state: PlaygroundState) => playgroundReducer(state, { type: 'reset' })

// The Hotkeys Guide dialog: opened and closed through `useHotkeyHelpStore`, with the "Try it" playground above the reference.
// While the playground is collapsed it releases its keys and its Escape interceptor, so Escape closes the dialog directly.
// Draw it as `HotkeyHelpModal(h, { props: {} })`.
export const HotkeyHelpModal = Html.component({
	name: 'HotkeyHelpModal',
	props: Schema.Struct({}),
	model: Schema.Struct({
		isOpen: Schema.Boolean,
		collapsed: Schema.Boolean,
		playground: opaque<PlaygroundState>(),
		displays: opaque<KeybindingDisplays>(),
	}),
	message: HotkeyHelpModalMessage,
}).make({
	init: ($) =>
		$.set({
			isOpen: useHotkeyHelpStore.getState().isOpen,
			collapsed: collapsedOf(readStoredJson(HOTKEYS_PLAYGROUND_COLLAPSED_KEY)),
			playground: initialPlaygroundState,
			displays: readKeybindingDisplays(),
		}).run(EnsurePlaygroundCollapsed.make({})),
	update: {
		ChangedOpen: ($, { open }) => $.evolve({ isOpen: open }),
		ChangedCollapsed: ($, { collapsed }) => $.evolve({ collapsed }),
		ChangedKeybindingDisplays: ($, { displays }) => $.evolve({ displays }),
		PressedPlaygroundKey: ($, { action }) =>
			$.evolve({ playground: playgroundReducer($.model.playground, action) }),
		PressedPlaygroundEscape: ($) =>
			$.evolve({ playground: playgroundReducer($.model.playground, { type: 'escape' }) }),
		RequestedOpenHotkeyHelp: ($) => $.run(SetHotkeyHelpOpen.make({ open: true })),
		// Fresh tutorial on every open, as the React handler reset it on close.
		RequestedCloseHotkeyHelp: ($) =>
			$.evolve({ playground: resetPlayground }).run(SetHotkeyHelpOpen.make({ open: false })),
		ToggledPlayground: ($, { open }) =>
			$.evolve({ collapsed: !open }).run(WritePlaygroundCollapsed.make({ collapsed: !open })),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'open',
			zustandStream(useHotkeyHelpStore, (state) => state.isOpen).pipe(
				Stream.map((open) => HotkeyHelpModalMessage.ChangedOpen({ open })),
			),
		),
		Subscription.make(
			'collapsed',
			storedJsonStream(HOTKEYS_PLAYGROUND_COLLAPSED_KEY).pipe(
				Stream.map((raw) => HotkeyHelpModalMessage.ChangedCollapsed({ collapsed: collapsedOf(raw) })),
			),
		),
		Subscription.make(
			'keybinding-displays',
			keybindingDisplaysStream().pipe(
				Stream.map((displays) => HotkeyHelpModalMessage.ChangedKeybindingDisplays({ displays })),
			),
		),
		model.isOpen &&
			Subscription.make(
				'scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.HOTKEY_HELP,
					rootScopeDisabled: true,
					componentName: 'HotkeyHelpModal',
				}),
			),
		!model.collapsed &&
			Subscription.make(
				'playground-keys',
				playgroundKeyStream().pipe(
					Stream.map((action) => HotkeyHelpModalMessage.PressedPlaygroundKey({ action })),
				),
			),
		model.isOpen &&
			!model.collapsed &&
			playgroundConsumesEscape(model.playground) &&
			Subscription.make(
				'playground-escape',
				playgroundEscapeStream().pipe(Stream.map(() => HotkeyHelpModalMessage.PressedPlaygroundEscape())),
			),
	],
	view: (h, model) =>
		UiHotkeyHelpModal(h, {
			open: model.isOpen,
			onOpenChange: (open) =>
				open
					? HotkeyHelpModalMessage.RequestedOpenHotkeyHelp()
					: HotkeyHelpModalMessage.RequestedCloseHotkeyHelp(),
			groups: buildHotkeyHelpGroups(model.displays, { desktop: isDesktop() }),
			platform: shortcutPlatform,
			children: [
				h.section.class('mb-6 hidden md:block').children(
					Collapsible(h, {
						props: { open: !model.collapsed },
						onEmit: { Toggled: ({ open }) => HotkeyHelpModalMessage.ToggledPlayground({ open }) },
						view: (collapsible) =>
							CollapsibleRoot(collapsible, h.div).children(
								h.div
									.class('flex flex-wrap items-center justify-between gap-2 px-2 pb-1.5')
									.children(
										CollapsibleTrigger(
											collapsible,
											h.button.class(
												'flex items-center gap-1 rounded-sm text-[11px] font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring',
											),
										).children(
											model.collapsed
												? Icon(h, 'ChevronRight', ChevronRight, { class: 'size-3' })
												: Icon(h, 'ChevronDown', ChevronDown, { class: 'size-3' }),
											h.span.children('Try it'),
										),
									),
								CollapsibleContent(collapsible, h.div)?.children(
									PlaygroundControls(h, { state: model.playground }),
									HotkeyPlaygroundFrame(h, { state: model.playground }),
								),
							),
					}),
				),
			],
		}),
})
