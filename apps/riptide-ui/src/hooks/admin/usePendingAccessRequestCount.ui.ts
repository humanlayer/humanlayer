import { apiQueryStream } from '@/effect-ui/query.ui'

// `usePendingAccessRequestCount()` as a Stream of its `useQuery` result (schema: `opaque<QueryObserverResult<Data>>()`).
// Key the Subscription on the two auth primitives the hook read from `useBrowserAuth()`:
//   Subscription.make('pending-access-requests', [isLoading, isAdmin], ([isLoading, isAdmin]) =>
//     pendingAccessRequestCountStream({ isLoading, isAdmin }).pipe(Stream.map(toMessage)))
// with `isLoading` from `browserAuthStream()` and `isAdmin = roles?.includes('admin') ?? false`.
export const pendingAccessRequestCountStream = (input: { readonly isLoading: boolean; readonly isAdmin: boolean }) =>
	apiQueryStream((api) => {
		const options = api.queryClient.auth.admin.accessRequests.unreadCount.queryOptions({ input: {} })
		return {
			...options,
			queryKey: [...options.queryKey, api.authScope],
			enabled: !input.isLoading && input.isAdmin && Boolean(api.authScope.userId && api.authScope.organizationId),
			refetchInterval: 60_000,
			refetchOnWindowFocus: true,
		}
	})
