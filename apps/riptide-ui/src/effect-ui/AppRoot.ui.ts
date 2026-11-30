import { type Component, Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import type { AnyRouteMatch } from '@tanstack/react-router'
import { Cause, Predicate, Schema, Stream } from 'effect'

import { RouterErrorComponent } from '@/integrations/sentry/RouterErrorComponent.ui'

import { RouterBridge } from './bridge-keys'
import { readRouter } from './router.ui'
import { routeDraws } from './routes.ui'

const AppRootMessage = UiSchema.TaggedEnum({
	ChangedMatches: { matches: opaque<ReadonlyArray<AnyRouteMatch>>() },
})

type Matches = ReadonlyArray<AnyRouteMatch>

interface StoreLike {
	readonly get: () => unknown
}

interface Subscribable {
	readonly subscribe: (listener: () => void) => { readonly unsubscribe: () => void }
}

// The web router builds its stores with `createAtom` of `@tanstack/store`: they subscribe, though the core type says `get` only.
const isSubscribable = (store: StoreLike): store is StoreLike & Subscribable =>
	'subscribe' in store && typeof store.subscribe === 'function'

// The pages draw readers of owners above the router's outlet (the update state, the minimalist UI state...). Shared state is
// found by where a reader is declared: `RootLayout` takes the pages as a `Render` prop and calls it inside its providers, so
// the readers are declared under their owners, though the type of one page cannot name an owner it has no closure in.
const erased = <Msg>(content: View.Content<Msg, Component.Shared.Any> | null): View.Content<Msg, never> | null => {
	// SAFETY: every owner a page reads (`UpdateProvider`, `UiProvider`...) is an ancestor of the place `RootLayout` calls it from.
	return content as View.Content<Msg, never> | null
}

// One match is the same match while the router keeps the object it presented: the stores replace an object when it changes.
const sameMatches = (left: Matches, right: Matches) =>
	left.length === right.length && left.every((match, index) => match === right[index])

// `renderRouteNotFound` with no `notFoundComponent` configured anywhere: the router's own default.
const NotFound = <Msg>(h: Html.H<Msg>) => h.p.children('Not Found')

// The error component of the router (`defaultErrorComponent`). Its `reset` re-rendered a boundary that threw again at once:
// nothing is left to do for it here.
const RouteError = <Msg>(h: Html.H<Msg>, key: string, error: unknown) =>
	RouterErrorComponent(h, {
		key,
		props: { error, info: undefined },
		onEmit: { RequestedReset: () => undefined },
	})

// What `<Match>` and `<Outlet>` drew for the match at `index`, around the page of the matches after it: the page of
// its route, its error, its not-found state, or nothing while it is pending. The matches after it are a `Render`, drawn by
// whoever places this match with the `h` of the view that places it.
const drawMatch = <Msg>(
	h: Html.H<Msg>,
	matches: Matches,
	index: number,
): View.Content<Msg, Component.Shared.Any> | null => {
	const match = matches[index]
	if (match === undefined) {
		return null
	}
	const { routeId } = match
	if (match.status === 'notFound') {
		return NotFound(h)
	}
	if (match.status === 'error') {
		return RouteError(h, `error:${match.id}`, match.error)
	}
	const draw = match.status === 'success' ? routeDraws.get(routeId) : undefined
	if (draw === undefined) {
		return null
	}
	return draw(h, {
		match,
		// A route that has no child for the location (`_notFound`) draws the not-found element where its outlet sits.
		outlet: (inner) => (match._notFound ? NotFound(inner) : drawMatch(inner, matches, index + 1)),
		fallback: (result) =>
			Predicate.isTagged(result, 'Failure')
				? RouteError(h, `failed:${routeId}`, Cause.squash(result.cause))
				: h.text(''),
	})
}

/**
 * The root of the app, in place of React's `<RouterProvider>`: it follows the router's matches and draws the matched chain,
 * the root layout around each layout route around the page, every one handed to its parent through the `outlet` slot
 * (`routes.ui.ts` maps route ids to ports). The router stays TanStack's: `main.ui.ts` loads it and feeds it history moves.
 * Mount it with `BrowserHost.mount(AppRoot, {}, element)` after `stageBridge(RouterBridge, router)`.
 */
export const AppRoot = Html.component({
	name: 'AppRoot',
	props: Schema.Struct({}),
	model: Schema.Struct({ matches: opaque<Matches>() }),
	message: AppRootMessage,
	restore: false,
}).make({
	init: () => ({ matches: readRouter().stores.matches.get() }),
	update: {
		ChangedMatches: ($, { matches }) => $.evolve({ matches }),
	},
	subscriptions: () => [
		Subscription.make(
			'matches',
			bridgeStream(RouterBridge).pipe(
				Stream.switchMap((router) =>
					storeStream({
						subscribe: (changed) => {
							const { matches } = router.stores
							if (!isSubscribable(matches)) {
								return () => undefined
							}
							const subscription = matches.subscribe(changed)
							return () => subscription.unsubscribe()
						},
						read: () => router.stores.matches.get(),
					}),
				),
				Stream.changesWith(sameMatches),
				Stream.map((matches) => AppRootMessage.ChangedMatches({ matches })),
			),
		),
	],
	view: (h, { matches }) => erased(drawMatch(h, matches, 0)) ?? h.text(''),
})
