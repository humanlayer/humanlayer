import { BrowserHost } from '@effect/ui/html'
import { announceBridge, stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { QueryClient } from '@tanstack/query-core'
import { createRouter, trimPathRight } from '@tanstack/react-router'
import { Effect, Layer } from 'effect'

import { AppRoot } from '@/effect-ui/AppRoot.ui'
import { QueryClientBridge, RouterBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { initializeSentry } from '@/integrations/sentry/sentry'

import { routeTree } from './routeTree.gen'

import './styles.css'

const devstackId = import.meta.env.VITE_PUBLIC_DEVSTACK_ID
if (devstackId) {
	document.title = devstackId
	const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
	const devstackColor = `#${import.meta.env.VITE_PUBLIC_DEVSTACK_COLOR}`
	if (favicon && /^#[\da-f]{6}$/i.test(devstackColor)) {
		favicon.href = `data:image/svg+xml,${encodeURIComponent(
			`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${devstackColor}"/><path d="M20 44a10 10 0 0 1-1-20 15 15 0 0 1 28 6 7 7 0 0 1-2 14Z" fill="#1b1e28"/></svg>`,
		)}`
	}
}

// Create query client
const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			staleTime: 30_000,
			retry: 1,
		},
	},
})

// Create router. A route's error is drawn by `AppRoot` with the port of `RouterErrorComponent` (the React entry's
// `defaultErrorComponent`).
const router = createRouter({
	routeTree,
	context: { queryClient },
	defaultPreload: 'intent',
	scrollRestoration: true,
	defaultStructuralSharing: true,
	defaultPreloadStaleTime: 0,
})

// Initialize Sentry with TanStack Router integration
initializeSentry(router)

// Register router for type safety
declare module '@tanstack/react-router' {
	interface Register {
		router: typeof router
	}
}

// The router and the query client are what the React root's providers held; the ports read them from the bridge.
// The sync collections are staged by `SyncProvider` once it has them: a page outside the signed-in frame reads none.
stageBridge(RouterBridge, router)
stageBridge(QueryClientBridge, queryClient)
stageBridge(SyncBridge, null)
stageBridge(SyncInternalBridge, null)
announceBridge()

/**
 * What React's `Transitioner` did for the router, without a React renderer: commit a match change at once (the stores
 * notify `AppRoot`), load on every history change, and load once at start, first correcting a location that is not the
 * canonical form of itself. The `onRendered` event follows the commit by a few microtasks, not a React commit.
 */
const startRouter = () => {
	router.startTransition = async (fn) => {
		fn()
		await Promise.resolve()
		await Promise.resolve()
		return true
	}
	router.history.subscribe(router.load)
	router.updateLatestLocation()
	const location = router.latestLocation
	const nextLocation = router.buildLocation({
		to: location.pathname,
		search: true,
		params: true,
		hash: true,
		state: true,
		_includeValidateSearch: true,
	})
	if (trimPathRight(location.publicHref) !== trimPathRight(nextLocation.publicHref)) {
		void router.commitLocation({ ...nextLocation, replace: true, ignoreBlocker: true })
		return
	}
	if (!router._tx) {
		router.load({ sync: true }).catch(console.error)
	}
}

// Render
const rootElement = document.getElementById('app')
if (rootElement && !rootElement.innerHTML) {
	// The document's head is the page's own (`index.html`, the devstack title, `DynamicDocumentTitle`).
	Layer.launch(BrowserHost.mount(AppRoot, {}, rootElement, { head: false })).pipe(Effect.runFork)
	startRouter()
}
