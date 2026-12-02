import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { isMobileStream, readIsMobileNow } from '@humanlayer/ui/hooks/use-mobile.ui'
import type { HistoryState, RouterHistory } from '@tanstack/react-router'
import { Effect, Queue, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { readRouter } from '@/effect-ui/router.ui'
import { MAX_HORIZONTAL_TABS, useHorizontalTabsStore } from '@/hooks/stores/horizontalTabsStore'
import { isDesktop } from '@/lib/utils'

import {
	findHorizontalTabForNotification,
	type HorizontalTabNotificationDestination,
} from './horizontalTabNotificationDestination'

export function hasAuthorizationCallbackParams(href: string): boolean {
	const search = href.slice(href.indexOf('?') + 1).split('#', 1)[0]
	if (!search || search === href) return false

	const params = new URLSearchParams(search)
	return params.has('code') || params.has('state') || params.has('error')
}

export function isAuthenticationRoute(href: string): boolean {
	return /^\/auth(?:[/?#]|$)/.test(href)
}

function updateHorizontalTabFromHistory(tabId: string, href: string): void {
	const { selectedTabId, tabs } = useHorizontalTabsStore.getState()
	const tab = tabs.find((candidate) => candidate.id === tabId)
	if (!tab || (selectedTabId === tabId && tab.href === href)) return

	useHorizontalTabsStore.setState({
		selectedTabId: tabId,
		tabs: tabs.map((tab) => (tab.id === tabId && tab.href !== href ? { ...tab, href } : tab)),
	})
}

export function synchronizeHorizontalTabHistoryLocation(
	location: { href: string; state: HistoryState },
	history: RouterHistory,
): void {
	if (isAuthenticationRoute(location.href)) return

	const store = useHorizontalTabsStore.getState()
	const historyTabId = location.state.nativeTabId
	if (historyTabId && store.tabs.some((tab) => tab.id === historyTabId)) {
		updateHorizontalTabFromHistory(historyTabId, location.href)
		return
	}

	if (!store.selectedTabId) return
	store.updateSelectedTabHref(location.href)
	if (history.location.state.nativeTabId !== store.selectedTabId) {
		history.replace(location.href, location.state, { ignoreBlocker: true })
	}
}

const HorizontalTab = Schema.Struct({ id: Schema.String, href: Schema.String })

export const HorizontalTabsProviderMessage = UiSchema.TaggedEnum({
	ChangedTabs: { tabs: Schema.Array(HorizontalTab) },
	ChangedSelectedTabId: { selectedTabId: Schema.NullOr(Schema.String) },
	ChangedHasHydrated: { hasHydrated: Schema.Boolean },
	ChangedIsMobile: { isMobile: Schema.Boolean },
	CompletedRestoreHorizontalTabs: {},
	RequestedCreateTasksTab: {},
	RequestedSelectTab: { tabId: Schema.String },
	RequestedSelectAdjacentTab: { direction: Schema.Literals([-1, 1]) },
	RequestedCloseTab: { tabId: Schema.String },
	RequestedOpenNotificationDestination: { destination: opaque<HorizontalTabNotificationDestination>() },
	RequestedOpenIncomingDestination: { href: Schema.String },
})

const navigateTo = (options: { readonly href: string; readonly replace?: boolean }) =>
	Effect.tryPromise(() => readRouter().navigate(options)).pipe(Effect.ignore)

const currentHref = () => readRouter().state.location.href

const CreateTasksTab = Command.make('app/horizontal-tabs/CreateTasksTab', {}, () =>
	Effect.suspend(() => {
		const tab = useHorizontalTabsStore.getState().appendAndSelectTab('/sessions?tab=tasks', currentHref())
		if (!tab) {
			toast.error(`A maximum of ${MAX_HORIZONTAL_TABS} tabs can be open at once.`)
			return Effect.void
		}
		return navigateTo({ href: tab.href, replace: true })
	}).pipe(Effect.as(Component.noop)),
)

const SelectTab = Command.make('app/horizontal-tabs/SelectTab', { args: { tabId: Schema.String } }, ({ tabId }) =>
	Effect.suspend(() => {
		const tab = useHorizontalTabsStore.getState().selectTab(tabId, currentHref())
		return tab ? navigateTo({ href: tab.href, replace: true }) : Effect.void
	}).pipe(Effect.as(Component.noop)),
)

const SelectAdjacentTab = Command.make(
	'app/horizontal-tabs/SelectAdjacentTab',
	{ args: { direction: Schema.Literals([-1, 1]) } },
	({ direction }) =>
		Effect.suspend(() => {
			const store = useHorizontalTabsStore.getState()
			const selectedIndex = store.tabs.findIndex((tab) => tab.id === store.selectedTabId)
			const adjacentTab = store.tabs[selectedIndex + direction]
			if (!adjacentTab) {
				return Effect.void
			}
			const tab = store.selectTab(adjacentTab.id, currentHref())
			return tab ? navigateTo({ href: tab.href, replace: true }) : Effect.void
		}).pipe(Effect.as(Component.noop)),
)

const CloseTab = Command.make('app/horizontal-tabs/CloseTab', { args: { tabId: Schema.String } }, ({ tabId }) =>
	Effect.suspend(() => {
		const nextTab = useHorizontalTabsStore.getState().closeTab(tabId, currentHref())
		return nextTab ? navigateTo({ href: nextTab.href, replace: true }) : Effect.void
	}).pipe(Effect.as(Component.noop)),
)

const OpenNotificationDestination = Command.make(
	'app/horizontal-tabs/OpenNotificationDestination',
	{ args: { destination: opaque<HorizontalTabNotificationDestination>() } },
	({ destination }) =>
		Effect.suspend(() => {
			const store = useHorizontalTabsStore.getState()
			const href = currentHref()
			const matchingTab = findHorizontalTabForNotification(store.tabs, destination)
			if (matchingTab) {
				store.selectTab(matchingTab.id, href)
				return navigateTo({ href: destination.href, replace: true })
			}

			const tab = store.appendAndSelectTab(destination.href, href)
			if (tab) {
				return navigateTo({ href: tab.href, replace: true })
			}

			return navigateTo({ href: destination.href })
		}).pipe(Effect.as(Component.noop)),
)

const OpenIncomingDestination = Command.make(
	'app/horizontal-tabs/OpenIncomingDestination',
	{ args: { href: Schema.String } },
	({ href }) =>
		Effect.suspend(() => {
			const store = useHorizontalTabsStore.getState()
			const from = currentHref()
			const matchingTab = store.tabs.find((tab) => tab.href === href)
			if (matchingTab) {
				store.selectTab(matchingTab.id, from)
				return navigateTo({ href, replace: true })
			}

			const tab = store.appendAndSelectTab(href, from)
			if (tab) {
				return navigateTo({ href: tab.href, replace: true })
			}

			store.updateSelectedTabHref(href)
			return navigateTo({ href, replace: true })
		}).pipe(Effect.as(Component.noop)),
)

// The provider's mount effect: restore the selected tab once the store has hydrated, then keep the tab's href in step
// with the router. It ends with the provider (or when the app turns mobile); `CompletedRestoreHorizontalTabs` is what
// `setIsReady(true)` was.
const RestoreHorizontalTabs = Stream.callback<typeof HorizontalTabsProviderMessage.Type>((queue) =>
	Effect.acquireRelease(
		Effect.sync(() => {
			const router = readRouter()
			let cancelled = false
			let isReady = false
			const restore = async () => {
				const href = router.state.location.href
				const tab = useHorizontalTabsStore.getState().initializeHorizontalTabs(href)
				try {
					// Auth owns these routes. Restoring a protected tab here causes a loop:
					// auth redirects to sign-in, remounting this provider, which restores again.
					if (!isAuthenticationRoute(href) && !hasAuthorizationCallbackParams(href) && tab.href !== href) {
						await router.navigate({ href: tab.href, replace: true })
					}
				} finally {
					if (!cancelled) {
						isReady = true
						synchronizeHorizontalTabHistoryLocation(router.state.location, router.history)
						Queue.offerUnsafe(queue, HorizontalTabsProviderMessage.CompletedRestoreHorizontalTabs())
					}
				}
			}
			const stopHydrationListener = useHorizontalTabsStore.getState().hasHydrated
				? undefined
				: useHorizontalTabsStore.persist.onFinishHydration(() => void restore())
			if (stopHydrationListener === undefined) {
				void restore()
			}

			const unsubscribe = router.subscribe('onResolved', (event) => {
				if (isReady) {
					synchronizeHorizontalTabHistoryLocation(event.toLocation, router.history)
				}
			})
			return () => {
				cancelled = true
				stopHydrationListener?.()
				unsubscribe()
			}
		}),
		(stop) => Effect.sync(stop),
	),
)

// What `useHorizontalTabs()` returned outside a desktop provider: no tabs, and every action a no-op (a request nobody acts on).
const UNAVAILABLE = {
	isAvailable: false,
	tabs: [] as ReadonlyArray<typeof HorizontalTab.Type>,
	selectedTabId: null as string | null,
	canCreateTab: false,
}

const isActive = (model: { readonly isMobile: boolean }) => isDesktop() && !model.isMobile

// The port of `HorizontalTabsProvider`, whose context stays for React callers. It owns the tab strip's state and the
// restore, and shares `{ isAvailable, tabs, selectedTabId, canCreateTab }` with everything drawn in its closure.
// Draw it as `HorizontalTabsProvider(h, { props: {}, view: (horizontalTabsProvider) => horizontalTabsProvider.ready ? children : View.text('') })`:
// `ready` is false until the tabs are restored, when React rendered nothing. A reader lists `reads: { tabs: HorizontalTabsProvider }`
// (`optional: true` outside it) and reads `h.reads.tabs` or `$.reads.tabs`. The actions of the context are messages:
// `$.send(HorizontalTabsProvider, HorizontalTabsProviderMessage.RequestedSelectTab({ tabId }))`, `RequestedCreateTasksTab()`,
// `RequestedSelectAdjacentTab({ direction })`, `RequestedCloseTab({ tabId })`, `RequestedOpenNotificationDestination({ destination })`
// and `RequestedOpenIncomingDestination({ href })`. Where the provider is unavailable (mobile, or not the desktop app) they do nothing.
export const HorizontalTabsProvider = Html.component({
	name: 'HorizontalTabsProvider',
	props: Schema.Struct({}),
	model: Schema.Struct({
		tabs: Schema.Array(HorizontalTab),
		selectedTabId: Schema.NullOr(Schema.String),
		hasHydrated: Schema.Boolean,
		isMobile: Schema.Boolean,
		isReady: Schema.Boolean,
	}),
	message: HorizontalTabsProviderMessage,
	shares: {
		value: ({ model }) =>
			isActive(model)
				? {
						isAvailable: true,
						tabs: model.tabs,
						selectedTabId: model.selectedTabId,
						canCreateTab: model.tabs.length < MAX_HORIZONTAL_TABS,
					}
				: UNAVAILABLE,
		receives: [
			'RequestedCreateTasksTab',
			'RequestedSelectTab',
			'RequestedSelectAdjacentTab',
			'RequestedCloseTab',
			'RequestedOpenNotificationDestination',
			'RequestedOpenIncomingDestination',
		],
	},
	restore: false,
}).make({
	init: () => {
		const { tabs, selectedTabId, hasHydrated } = useHorizontalTabsStore.getState()
		return { tabs, selectedTabId, hasHydrated, isMobile: readIsMobileNow(), isReady: false }
	},
	update: {
		ChangedTabs: ($, { tabs }) => $.evolve({ tabs }),
		ChangedSelectedTabId: ($, { selectedTabId }) => $.evolve({ selectedTabId }),
		ChangedHasHydrated: ($, { hasHydrated }) => $.evolve({ hasHydrated }),
		// A switch between the mobile and desktop provider started the desktop one over.
		ChangedIsMobile: ($, { isMobile }) =>
			isMobile === $.model.isMobile ? $.model : $.evolve({ isMobile, isReady: false }),
		CompletedRestoreHorizontalTabs: ($) => $.evolve({ isReady: true }),
		RequestedCreateTasksTab: ($) => (isActive($.model) ? $.run(CreateTasksTab.make({})) : $.model),
		RequestedSelectTab: ($, { tabId }) => (isActive($.model) ? $.run(SelectTab.make({ tabId })) : $.model),
		RequestedSelectAdjacentTab: ($, { direction }) =>
			isActive($.model) ? $.run(SelectAdjacentTab.make({ direction })) : $.model,
		RequestedCloseTab: ($, { tabId }) => (isActive($.model) ? $.run(CloseTab.make({ tabId })) : $.model),
		RequestedOpenNotificationDestination: ($, { destination }) =>
			isActive($.model) ? $.run(OpenNotificationDestination.make({ destination })) : $.model,
		RequestedOpenIncomingDestination: ($, { href }) =>
			isActive($.model) ? $.run(OpenIncomingDestination.make({ href })) : $.model,
	},
	parts: (_, model) => ({ ready: !isActive(model) || (model.hasHydrated && model.isReady) }),
	subscriptions: ({ model }) => [
		Subscription.make(
			'is-mobile',
			isMobileStream().pipe(
				Stream.map((isMobile) => HorizontalTabsProviderMessage.ChangedIsMobile({ isMobile })),
			),
		),
		isActive(model) &&
			Subscription.make(
				'tabs',
				zustandStream(useHorizontalTabsStore, (state) => state.tabs).pipe(
					Stream.map((tabs) => HorizontalTabsProviderMessage.ChangedTabs({ tabs })),
				),
			),
		isActive(model) &&
			Subscription.make(
				'selected-tab-id',
				zustandStream(useHorizontalTabsStore, (state) => state.selectedTabId).pipe(
					Stream.map((selectedTabId) =>
						HorizontalTabsProviderMessage.ChangedSelectedTabId({ selectedTabId }),
					),
				),
			),
		isActive(model) &&
			Subscription.make(
				'has-hydrated',
				zustandStream(useHorizontalTabsStore, (state) => state.hasHydrated).pipe(
					Stream.map((hasHydrated) => HorizontalTabsProviderMessage.ChangedHasHydrated({ hasHydrated })),
				),
			),
		isActive(model) && Subscription.make('restore-horizontal-tabs', RestoreHorizontalTabs),
	],
})
