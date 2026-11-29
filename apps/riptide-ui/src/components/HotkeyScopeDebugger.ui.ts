import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Schema, Stream } from 'effect'

import { HotkeyScopesBridge } from '@/effect-ui/bridge-keys'
import { hotkeyStream } from '@/effect-ui/hotkeys.ui'

import { scopeManager } from '../hooks/hotkeys/scopeManager'

const ScopeEntryView = Schema.Struct({
	id: Schema.String,
	scope: Schema.String,
	rootDisabled: Schema.Boolean,
	component: Schema.optional(Schema.String),
})

const HotkeyScopeDebuggerMessage = UiSchema.TaggedEnum({
	ChangedStack: { stack: Schema.Array(ScopeEntryView) },
	ChangedActiveScopes: { scopes: Schema.Array(Schema.String) },
	PressedToggleHotkey: {},
	ClickedClose: {},
})

const readStack = () =>
	scopeManager.getStack().map(({ id, scope, rootDisabled, component }) => ({ id, scope, rootDisabled, component }))

// The hotkey is dev-only, as the component is.
const hotkeyEnabled = () => import.meta.env.DEV

export const HotkeyScopeDebugger = Html.component({
	name: 'HotkeyScopeDebugger',
	props: Schema.Struct({}),
	model: Schema.Struct({
		stack: Schema.Array(ScopeEntryView),
		showDebugger: Schema.Boolean,
		activeScopes: Schema.Array(Schema.String),
	}),
	message: HotkeyScopeDebuggerMessage,
}).make({
	init: () => ({
		stack: readStack(),
		showDebugger: false,
		activeScopes: readBridge(HotkeyScopesBridge).activeScopes,
	}),
	update: {
		ChangedStack: ($, { stack }) => $.evolve({ stack }),
		ChangedActiveScopes: ($, { scopes }) => $.evolve({ activeScopes: scopes }),
		PressedToggleHotkey: ($) => $.evolve({ showDebugger: !$.model.showDebugger }),
		ClickedClose: ($) => $.evolve({ showDebugger: false }),
	},
	subscriptions: () => [
		Subscription.make(
			'scope-stack',
			storeStream({ subscribe: (changed) => scopeManager.subscribe(() => changed()), read: readStack }).pipe(
				Stream.map((stack) => HotkeyScopeDebuggerMessage.ChangedStack({ stack })),
			),
		),
		Subscription.make(
			'active-scopes',
			bridgeStream(HotkeyScopesBridge).pipe(
				Stream.map((context) =>
					HotkeyScopeDebuggerMessage.ChangedActiveScopes({ scopes: context.activeScopes }),
				),
			),
		),
		// Global hotkey to toggle debugger visibility (dev mode only); no scopes specified, so it works in the wildcard scope.
		hotkeyEnabled() &&
			Subscription.make(
				'toggle-hotkey',
				hotkeyStream('alt+shift+h', { preventDefault: true }).pipe(
					Stream.map(() => HotkeyScopeDebuggerMessage.PressedToggleHotkey()),
				),
			),
	],
	view: (h, model) => {
		if (!import.meta.env.DEV || !model.showDebugger) {
			return h.text('')
		}
		const { stack } = model
		return h.div.class('fixed top-4 right-4 bg-black/90 text-white p-4 rounded-lg max-w-md z-[9999]').children(
			h.div.class('flex justify-between items-center mb-2').children(
				h.h3.class('text-xs font-bold').children('Hotkey Scope Stack'),
				Tooltip(h, {
					props: {},
					view: (tooltip) =>
						TooltipTrigger(
							tooltip,
							h.button
								.attr('type', 'button')
								.class('text-gray-400 hover:text-white text-xs')
								.on('click', HotkeyScopeDebuggerMessage.ClickedClose()),
						).children(
							'x',
							TooltipContent(h, tooltip, {
								children: [
									h.p
										.class('flex items-center gap-1')
										.children('Close ', KeyboardShortcut(h).children('Alt+Shift+H')),
								],
							}),
						),
				}),
			),
			h.div.class('space-y-1').children(
				h.div
					.class('text-xs')
					.children(
						h.span.class('text-gray-400').children('Active Scopes:'),
						h.span.class('ml-2 text-green-400').children(model.activeScopes.join(', ')),
					),
				h.div.class('text-xs').children(h.span.class('text-gray-400').children(`Stack (${stack.length}):`)),
				stack.map((entry, index) =>
					h.div
						.key(entry.id)
						.class(`text-xs pl-4 ${index === stack.length - 1 ? 'text-yellow-400' : 'text-gray-300'}`)
						.children(
							index === stack.length - 1 && '> ',
							entry.scope,
							entry.component !== undefined && entry.component !== '' && ` (${entry.component})`,
							entry.rootDisabled && ' [root disabled]',
						),
				),
			),
		)
	},
})
