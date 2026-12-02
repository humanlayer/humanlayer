import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema } from 'effect'

import { setWindowAppearance } from '@/integrations/desktop/theme'

export type ThemePreference = 'system' | 'light' | 'dark'

const ToastAction = Schema.Struct({ label: Schema.String, run: opaque<() => void>() })

const ToastShown = Schema.Struct({ id: Schema.Number, text: Schema.String, action: Schema.optional(ToastAction) })

const UiStateModel = Schema.Struct({
	sidebarOpen: Schema.Boolean,
	taskSidebarOpen: Schema.Boolean,
	attentionView: Schema.Boolean,
	panelOpen: Schema.Boolean,
	searchOpen: Schema.Boolean,
	theme: opaque<ThemePreference>(),
	// The toast on screen; `id` tells a repeat of the same text from the one before.
	toast: Schema.NullOr(ToastShown),
	toastCount: Schema.Number,
})

// What the readers send: the messages a `useUi()` caller used to reach through a function.
export const UiStateMessage = UiSchema.TaggedEnum({
	ToggledTaskSidebar: {},
	RequestedTaskSidebarCloseOnNarrow: {},
	ToggledSidebar: {},
	RequestedSidebarCloseOnNarrow: {},
	ToggledPanel: {},
	ToggledAttentionView: {},
	ShowedAttentionView: {},
	ChangedSearchOpen: { open: Schema.Boolean },
	PickedTheme: { theme: opaque<ThemePreference>() },
	ShowedToast: { text: Schema.String, action: Schema.optional(ToastAction) },
	DismissedToast: { id: Schema.Number },
	ClosedTaskSidebar: {},
	ClosedSidebar: {},
})

export const readStored = <T extends string>(key: string, fallback: T): T => {
	try {
		return (localStorage.getItem(key) as T | null) ?? fallback
	} catch {
		return fallback
	}
}

const store = (key: string, value: string) => {
	try {
		localStorage.setItem(key, value)
	} catch {
		// The current view still works when the browser blocks storage.
	}
}

// Closes the task sidebar when the window is narrow; focus follows the frame after it.
const CloseTaskSidebarOnNarrow = Command.make('app/ui-state/CloseTaskSidebarOnNarrow', {}, () =>
	Effect.sync(() => {
		if (!matchMedia('(max-width: 1050px)').matches) {
			return Component.noop
		}
		requestAnimationFrame(() =>
			document.querySelector<HTMLElement>('.task-primary:not([hidden]), .task-content > .main')?.focus(),
		)
		return UiStateMessage.ClosedTaskSidebar()
	}),
)

const CloseSidebarOnNarrow = Command.make('app/ui-state/CloseSidebarOnNarrow', {}, () =>
	Effect.sync(() => (matchMedia('(max-width: 900px)').matches ? UiStateMessage.ClosedSidebar() : Component.noop)),
)

const StorePreference = Command.make(
	'app/ui-state/StorePreference',
	{ args: { key: Schema.String, value: Schema.String } },
	({ key, value }) =>
		Effect.sync(() => {
			store(key, value)
			return Component.noop
		}),
)

const StoreTheme = Command.make(
	'app/ui-state/StoreTheme',
	{ args: { theme: opaque<ThemePreference>() } },
	({ theme }) =>
		Effect.sync(() => store('hl-min-theme', theme)).pipe(
			// The window only follows the OS again when it is told 'system'; see useWindowAppearance.
			Effect.andThen(Effect.ignore(Effect.tryPromise(() => setWindowAppearance(theme)))),
			Effect.as(Component.noop),
		),
)

// The minimalist frame's `UiProvider`, owning the state `useUi()` read, as the root would.
// Draw it as `UiProvider(h, { props: {}, view: () => children })`. A reader lists `reads: { ui: UiProvider }`, reads
// `h.reads.ui.sidebarOpen`, and acts with `$.send(UiProvider, UiStateMessage.ToggledSidebar())`.
export const UiProvider = Html.component({
	name: 'UiProvider',
	props: Schema.Struct({}),
	model: UiStateModel,
	message: UiStateMessage,
	shares: {
		value: ({ model }) => ({
			sidebarOpen: model.sidebarOpen,
			taskSidebarOpen: model.taskSidebarOpen,
			attentionView: model.attentionView,
			panelOpen: model.panelOpen,
			searchOpen: model.searchOpen,
			theme: model.theme,
			toast: model.toast,
		}),
		receives: [
			'ToggledTaskSidebar',
			'RequestedTaskSidebarCloseOnNarrow',
			'ToggledSidebar',
			'RequestedSidebarCloseOnNarrow',
			'ToggledPanel',
			'ToggledAttentionView',
			'ShowedAttentionView',
			'ChangedSearchOpen',
			'PickedTheme',
			'ShowedToast',
			'DismissedToast',
		],
	},
}).make({
	init: () => ({
		sidebarOpen: !matchMedia('(max-width: 900px)').matches && readStored('hl-min-sidebar', 'open') === 'open',
		taskSidebarOpen: !matchMedia('(max-width: 1050px)').matches,
		attentionView: false,
		panelOpen:
			!matchMedia('(max-width: 1200px)').matches &&
			readStored<'open' | 'closed'>('hl-min-panel', 'closed') === 'open',
		searchOpen: false,
		theme: readStored<ThemePreference>('hl-min-theme', 'system'),
		toast: null,
		toastCount: 0,
	}),
	update: {
		ToggledTaskSidebar: ($) => $.evolve({ taskSidebarOpen: (open) => !open }),
		RequestedTaskSidebarCloseOnNarrow: ($) => $.run(CloseTaskSidebarOnNarrow.make({})),
		ClosedTaskSidebar: ($) => $.evolve({ taskSidebarOpen: false }),
		ToggledSidebar: ($) =>
			$.evolve({ sidebarOpen: (open) => !open }).run(
				StorePreference.make({ key: 'hl-min-sidebar', value: $.model.sidebarOpen ? 'closed' : 'open' }),
			),
		RequestedSidebarCloseOnNarrow: ($) => $.run(CloseSidebarOnNarrow.make({})),
		ClosedSidebar: ($) => $.evolve({ sidebarOpen: false }),
		ToggledPanel: ($) =>
			$.evolve({ panelOpen: (open) => !open }).run(
				StorePreference.make({ key: 'hl-min-panel', value: $.model.panelOpen ? 'closed' : 'open' }),
			),
		ToggledAttentionView: ($) => $.evolve({ attentionView: (open) => !open }),
		ShowedAttentionView: ($) => $.evolve({ attentionView: true, sidebarOpen: true }),
		ChangedSearchOpen: ($, { open }) => $.evolve({ searchOpen: open }),
		PickedTheme: ($, { theme }) => $.evolve({ theme }).run(StoreTheme.make({ theme })),
		ShowedToast: ($, { text, action }) =>
			$.evolve({
				toastCount: (count) => count + 1,
				toast: { id: $.model.toastCount + 1, text, action },
			}),
		DismissedToast: ($, { id }) => $.evolve({ toast: (toast) => (toast?.id === id ? null : toast) }),
	},
})
