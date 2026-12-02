import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import type { NavigateOptions, RegisteredRouter, RouterState } from '@tanstack/react-router'
import { Effect, Stream } from 'effect'

import { RouterBridge } from './bridge-keys'

export const readRouter = () => readBridge(RouterBridge)

type State = RouterState<RegisteredRouter['routeTree']>

const ROUTER_EVENTS = ['onBeforeNavigate', 'onBeforeLoad', 'onLoad', 'onResolved', 'onRendered'] as const

// `useRouterState({ select })` as a Stream. Select a primitive (a pathname, one search param, one path param):
// a selector that builds an object emits on every router change.
//   routerStateStream((state) => state.location.pathname)
export const routerStateStream = <A>(select: (state: State) => A): Stream.Stream<A> =>
	bridgeStream(RouterBridge).pipe(
		Stream.switchMap((router) =>
			storeStream({
				// The router's public events; the selected value is compared by identity, so extra events cost nothing.
				subscribe: (changed) => {
					const stops = ROUTER_EVENTS.map((event) => router.subscribe(event, changed))
					return () => {
						stops.forEach((stop) => stop())
					}
				},
				read: () => select(router.state),
			}),
		),
	)

// `useLocation({ select: (location) => location.pathname })`.
export const pathnameStream = () => routerStateStream((state) => state.location.pathname)

// One search param of the current location (`Route.useSearch()` / `useSearch({ strict: false })`), as the router parsed it.
export const searchParamStream = (name: string) =>
	routerStateStream((state) => (state.location.search as Readonly<Record<string, unknown>>)[name])

// One path param of the deepest match (`useParams({ strict: false })`).
export const pathParamStream = (name: string) =>
	routerStateStream((state) => (state.matches.at(-1)?.params as Readonly<Record<string, string>> | undefined)?.[name])

// `navigate(options)` from `useNavigate()`, for a Command body: `Command.make('GoToSession', ...)(() => navigate({ to: '/sessions/$sessionId', params: { sessionId } }))`.
export const navigate = (options: NavigateOptions<RegisteredRouter>): Effect.Effect<void> =>
	Effect.promise(() => readRouter().navigate(options))

// The href `<Link {...options}>` renders, for `h.a.attr('href', hrefOf({ to: '/sessions', search: { tab: 'tasks' } }))`.
// A plain left click on such a link must still navigate in the app: add `.on('click', ..., { preventDefault: true })`
// that runs `navigate` with the same options (see `linkClick` in the brief).
export const hrefOf = (options: NavigateOptions<RegisteredRouter>): string => {
	const router = readRouter()
	// SAFETY: buildLocation takes the same options navigate does; its parameter type is only declared more narrowly.
	const location = router.buildLocation(options as Parameters<typeof router.buildLocation>[0])
	return router.history.createHref(location.href)
}
