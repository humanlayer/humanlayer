import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import {
	type DefaultError,
	MutationObserver,
	type MutationObserverOptions,
	type QueryKey,
	QueryObserver,
	type QueryObserverOptions,
	type QueryObserverResult,
} from '@tanstack/react-query'
import { Effect, Stream } from 'effect'

import { ApiBridge, QueryClientBridge } from './bridge-keys'

type Api = ReturnType<typeof readApi>

// `useRiptideApi()`: `readApi().client.sessions.update(...)` for a direct call inside a Command (wrap it in `Effect.tryPromise`).
export const readApi = () => readBridge(ApiBridge)

export const readQueryClient = () => readBridge(QueryClientBridge)

// `useQuery(options)` as a Stream of its result (schema: `opaque<QueryObserverResult<Data>>()`): the result now, then after every change.
export const queryStream = <
	TQueryFnData,
	TError = DefaultError,
	TData = TQueryFnData,
	TKey extends QueryKey = QueryKey,
>(
	options: QueryObserverOptions<TQueryFnData, TError, TData, TQueryFnData, TKey>,
): Stream.Stream<QueryObserverResult<TData, TError>> =>
	Stream.suspend(() => {
		const observer = new QueryObserver(readQueryClient(), options)
		return storeStream({
			subscribe: (changed) => observer.subscribe(() => changed()),
			read: () => observer.getCurrentResult(),
		})
	})

// `useQuery(queryClient.x.y.queryOptions(...))` with the oRPC utils of `useRiptideApi()`. It restarts when the API client changes (sign-in, organization switch).
//   Subscription.make('orgs', apiQueryStream((api) => api.queryClient.auth.user.organizations.list.queryOptions({})).pipe(Stream.map(toMessage)))
export const apiQueryStream = <
	TQueryFnData,
	TError = DefaultError,
	TData = TQueryFnData,
	TKey extends QueryKey = QueryKey,
>(
	build: (api: Api) => QueryObserverOptions<TQueryFnData, TError, TData, TQueryFnData, TKey>,
): Stream.Stream<QueryObserverResult<TData, TError>> =>
	bridgeStream(ApiBridge).pipe(Stream.switchMap((api) => queryStream(build(api))))

// `useMutation(options).mutateAsync(variables)` as an Effect, for a Command body. The options' own onSuccess/onError still run.
export const mutate = <TData, TError = DefaultError, TVariables = void, TContext = unknown>(
	options: MutationObserverOptions<TData, TError, TVariables, TContext>,
	variables: TVariables,
): Effect.Effect<TData, TError> =>
	Effect.tryPromise({
		try: () => new MutationObserver(readQueryClient(), options).mutate(variables),
		// SAFETY: a mutation rejects with its TError.
		catch: (error) => error as TError,
	})
