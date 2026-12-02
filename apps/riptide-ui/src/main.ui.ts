// must be imported before React and React DOM so its devtools hook sees React attach.
// Dev-server only: every `vite build` aliases 'react-scan' to a no-op stub (see
// disable-react-scan-in-release-builds in vite.config.ts), so no channel ships it.
import { scan } from 'react-scan'

scan({
	enabled: false,
	showToolbar: true,
})

import { BrowserHost } from '@effect/ui/html'
import { announceBridge, stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { registerDroppedFilePathReader } from '@humanlayer/ui/lib/dropped-files'
import { QueryClient } from '@tanstack/query-core'
import { createBrowserHistory, createHashHistory, createRouter, trimPathRight } from '@tanstack/react-router'
import { Effect, Layer } from 'effect'

import { DevWarmupNotice } from '@/components/DevWarmupNotice.ui'
import { AppRoot } from '@/effect-ui/AppRoot.ui'
import { QueryClientBridge, RouterBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { initializeElectronClientRuntime } from '@/effects/electron-rpc/electron-client-runtime'
import { useHorizontalTabsStore } from '@/hooks/stores/horizontalTabsStore'
import { updateCli } from '@/integrations/desktop/diagnostics'
import { readDroppedPathsAsFiles } from '@/integrations/desktop/filesystem'

import './styles.css'
import { initializeSentry } from '@/integrations/sentry/sentry'
import { installFileDropNavigationGuard } from '@/lib/file-drop-navigation-guard'
import { createHorizontalTabHistory } from '@/lib/horizontal-tab-history'
import { logger } from '@/lib/logger'
import { migrateArtifactViewMode } from '@/lib/preferences'
import { shouldRetryQuery } from '@/lib/query-retry'
import { isDesktop } from '@/lib/utils'

import reportWebVitals from './reportWebVitals'
// Import the generated route tree
import { routeTree } from './routeTree.gen'

const devstackId = import.meta.env.VITE_PUBLIC_DEVSTACK_ID
if (devstackId) {
	document.title = devstackId
	const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
	const devstackColor = `#${import.meta.env.VITE_PUBLIC_DEVSTACK_COLOR}`
	if (favicon && /^#[\da-f]{6}$/i.test(devstackColor)) {
		favicon.href = `data:image/svg+xml,${encodeURIComponent(
			`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${devstackColor}"/><path d="M19 46 29 18h7l10 28h-7l-2-7H27l-2 7Zm10-13h6l-3-9Z" fill="#1b1e28"/></svg>`,
		)}`
	}
}

// Run localStorage migrations before the app renders
migrateArtifactViewMode()
initializeElectronClientRuntime()
// Stop a file dropped outside a drop zone from replacing the app with the file.
installFileDropNavigationGuard()
// Lets the drop zones upload a file that its engine reports only as a path.
registerDroppedFilePathReader(readDroppedPathsAsFiles)

updateCli().catch((error) => {
	logger.warn('Best-effort HumanLayer CLI self-update failed', {
		error: error instanceof Error ? error.message : String(error),
	})
})

// Create a new router instance
const queryClient = new QueryClient({
	defaultOptions: {
		queries: { retry: shouldRetryQuery },
	},
})
const baseHistory = window.location.protocol === 'file:' ? createHashHistory() : createBrowserHistory()
const history = createHorizontalTabHistory(baseHistory, () => {
	if (!isDesktop() || window.innerWidth < 768) return null
	return useHorizontalTabsStore.getState().selectedTabId
})
const router = createRouter({
	routeTree,
	history,
	context: {
		queryClient,
		preloadService: null,
	},
	defaultPreload: 'intent',
	scrollRestoration: true,
	defaultStructuralSharing: true,
	defaultPreloadStaleTime: 0,
})

// Initialize Sentry with TanStack Router integration
initializeSentry(router)

// Register the router instance for type safety
declare module '@tanstack/react-router' {
	interface Register {
		router: typeof router
	}
}

// The router and the query client are what the React root's providers held; the ports read them from the bridge.
// The sync collections are staged by `SyncProvider` once it has them: a page outside it (a shared artifact) reads none.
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

// Render the app
const rootElement = document.getElementById('app')
if (rootElement && !rootElement.innerHTML) {
	// The document's head is the page's own (`index.html`, the devstack title, `DynamicDocumentTitle`).
	Layer.launch(BrowserHost.mount(AppRoot, {}, rootElement, { head: false })).pipe(Effect.runFork)
	// The dev-only warmup notice sat beside the router in the React root; it has its own host, after the app's.
	if (import.meta.env.DEV && import.meta.hot) {
		const noticeHost = document.createElement('div')
		noticeHost.style.display = 'contents'
		document.body.append(noticeHost)
		Layer.launch(
			BrowserHost.mount(DevWarmupNotice, { hot: import.meta.hot }, noticeHost, {
				head: false,
				key: 'dev-warmup-notice',
			}),
		).pipe(Effect.runFork)
	}
	startRouter()
}

// If you want to start measuring performance in your app, pass a function
// to log results (for example: reportWebVitals(console.log))
// or send to an analytics endpoint. Learn more: https://bit.ly/CRA-vitals
reportWebVitals()
