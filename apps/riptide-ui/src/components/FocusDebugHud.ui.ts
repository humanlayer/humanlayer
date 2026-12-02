import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Schema, Stream } from 'effect'

import { HotkeyScopesBridge } from '@/effect-ui/bridge-keys'
import { editableHasDomFocus } from '@/hooks/hotkeys/editable-focus.ui'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'
import { type FocusHotkeyDebugEvent, useFocusStore } from '@/hooks/stores/focusStore'

function subscribeDomState(onStoreChange: () => void): () => void {
	const update = () => {
		onStoreChange()
	}
	document.addEventListener('focusin', update, true)
	document.addEventListener('focusout', update, true)
	window.addEventListener('popstate', update)
	window.addEventListener('storage', update)
	const observer = new MutationObserver(update)
	observer.observe(document.documentElement, {
		childList: true,
		subtree: true,
		attributes: true,
		attributeFilter: ['data-focus-debug-artifact-instance', 'data-focus-debug-navigation-enabled'],
	})
	queueMicrotask(update)
	return () => {
		document.removeEventListener('focusin', update, true)
		document.removeEventListener('focusout', update, true)
		window.removeEventListener('popstate', update)
		window.removeEventListener('storage', update)
		observer.disconnect()
	}
}

function focusDebugEnabled(): boolean {
	if (!import.meta.env.DEV) return false
	const queryEnabled = new URLSearchParams(window.location.search).get('focusDebug') === '1'
	const stored = window.localStorage.getItem('focusDebug')
	return queryEnabled || stored === '1' || stored === 'true'
}

function activeElementLabel(): string {
	const active = document.activeElement
	if (!(active instanceof HTMLElement)) return 'none'
	const className = typeof active.className === 'string' ? active.className.trim().replace(/\s+/g, '.') : ''
	return `${active.tagName.toLowerCase()}${className ? `.${className.slice(0, 64)}` : ''}`
}

function artifactNavigationInstances(): string {
	const instances = [...document.querySelectorAll<HTMLElement>('[data-focus-debug-artifact-instance]')]
	return instances.length === 0
		? 'none'
		: instances
				.map(
					(node) =>
						`${node.dataset.focusDebugArtifactInstance}:${node.dataset.focusDebugNavigationEnabled === 'true' ? 'on' : 'off'}`,
				)
				.join(', ')
}

// One string, so the store compares it by value: the active element, whether an editable holds focus, the artifact viewers.
function domDebugSnapshot(): string {
	return `${activeElementLabel()}\n${String(editableHasDomFocus())}\n${artifactNavigationInstances()}`
}

const FocusDebugHudMessage = UiSchema.TaggedEnum({
	ChangedDomSnapshot: { snapshot: Schema.String },
	ChangedFocusedArea: { area: Schema.String },
	ChangedLastHotkey: { hotkey: opaque<FocusHotkeyDebugEvent | null>() },
	ChangedSidebarViewerMounted: { mounted: Schema.Boolean },
	ChangedActiveScopes: { scopes: Schema.Array(Schema.String) },
})

// Dev-only overlay: draws only with `?focusDebug=1` or `localStorage.focusDebug` set to `1` or `true`.
export const FocusDebugHud = Html.component({
	name: 'FocusDebugHud',
	props: Schema.Struct({}),
	model: Schema.Struct({
		domSnapshot: Schema.String,
		focusedArea: Schema.String,
		lastHotkey: opaque<FocusHotkeyDebugEvent | null>(),
		sidebarViewerMounted: Schema.Boolean,
		activeScopes: Schema.Array(Schema.String),
	}),
	message: FocusDebugHudMessage,
}).make({
	init: ($) =>
		$.set({
			domSnapshot: domDebugSnapshot(),
			focusedArea: useFocusStore.getState().focusedArea,
			lastHotkey: useFocusStore.getState().lastHotkeyDebug,
			sidebarViewerMounted: useArtifactViewerStore.getState().isSidebarViewerMounted,
			activeScopes: readBridge(HotkeyScopesBridge).activeScopes,
		}),
	update: {
		ChangedDomSnapshot: ($, { snapshot }) => $.evolve({ domSnapshot: snapshot }),
		ChangedFocusedArea: ($, { area }) => $.evolve({ focusedArea: area }),
		ChangedLastHotkey: ($, { hotkey }) => $.evolve({ lastHotkey: hotkey }),
		ChangedSidebarViewerMounted: ($, { mounted }) => $.evolve({ sidebarViewerMounted: mounted }),
		ChangedActiveScopes: ($, { scopes }) => $.evolve({ activeScopes: scopes }),
	},
	subscriptions: () => [
		Subscription.make(
			'dom-state',
			storeStream({ subscribe: subscribeDomState, read: domDebugSnapshot }).pipe(
				Stream.map((snapshot) => FocusDebugHudMessage.ChangedDomSnapshot({ snapshot })),
			),
		),
		Subscription.make(
			'focused-area',
			zustandStream(useFocusStore, (state) => state.focusedArea).pipe(
				Stream.map((area) => FocusDebugHudMessage.ChangedFocusedArea({ area })),
			),
		),
		Subscription.make(
			'last-hotkey',
			zustandStream(useFocusStore, (state) => state.lastHotkeyDebug).pipe(
				Stream.map((hotkey) => FocusDebugHudMessage.ChangedLastHotkey({ hotkey })),
			),
		),
		Subscription.make(
			'sidebar-viewer-mounted',
			zustandStream(useArtifactViewerStore, (state) => state.isSidebarViewerMounted).pipe(
				Stream.map((mounted) => FocusDebugHudMessage.ChangedSidebarViewerMounted({ mounted })),
			),
		),
		Subscription.make(
			'active-scopes',
			bridgeStream(HotkeyScopesBridge).pipe(
				Stream.map((context) => FocusDebugHudMessage.ChangedActiveScopes({ scopes: context.activeScopes })),
			),
		),
	],
	view: (h, model) => {
		if (!focusDebugEnabled()) {
			return h.text('')
		}
		const [activeElement, editable, artifactNavigation] = model.domSnapshot.split('\n')
		const { lastHotkey } = model
		return h.aside
			.attr('data-focus-debug-hud', '')
			.class(
				'pointer-events-none fixed bottom-2 right-2 z-[10000] max-w-[min(36rem,calc(100vw-1rem))] bg-black/90 px-2 py-1.5 font-mono text-[10px] leading-4 text-white shadow-lg',
			)
			.children(
				h.div.children(`area=${model.focusedArea}`),
				h.div.children(`active=${activeElement}`),
				h.div.children(`editable=${editable}`),
				h.div.children(`sidebarViewerMounted=${String(model.sidebarViewerMounted)}`),
				h.div.children(`artifactNavigation=${artifactNavigation}`),
				h.div.children(`scopes=${model.activeScopes.join(',') || 'none'}`),
				h.div.children(
					'lastHotkey=',
					lastHotkey
						? `${lastHotkey.outcome}:${lastHotkey.key} (${lastHotkey.reason}; target=${lastHotkey.target})`
						: 'none',
				),
			)
	},
})
