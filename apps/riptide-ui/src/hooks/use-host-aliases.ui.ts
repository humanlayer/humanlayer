import { Effect, Stream } from 'effect'

import { apiQueryStream, mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'

type HostAlias = { hostId: string; displayName: string }

// `useHostAliases()` as a Stream of its result (schema: `opaque<QueryObserverResult<Array<...>>>()`), refetched every 15s.
//   Subscription.make('host-aliases', hostAliasesStream().pipe(Stream.map(ChangedHostAliases)))
export const hostAliasesStream = () =>
	apiQueryStream((api) => ({
		queryKey: ['host-aliases'],
		queryFn: async () => {
			const result = await api.client.hosts.alias.list({})
			return result.aliases
		},
		refetchInterval: 15_000, // Refresh every 15s
	}))

export type HostAliasesResult = Stream.Success<ReturnType<typeof hostAliasesStream>>

// `useUpsertHostAlias()`'s `mutate`, for a Command body. It updates the cached list at once and rolls back on error.
export const upsertHostAlias = (params: { hostId: string; displayName: string }) =>
	Effect.suspend(() => {
		const { client } = readApi()
		const queryClient = readQueryClient()
		return mutate<HostAlias, Error, HostAlias, { previous: Array<HostAlias> | undefined }>(
			{
				mutationFn: async (variables) => {
					return await client.hosts.alias.upsert(variables)
				},
				onMutate: async (variables) => {
					// Optimistic update
					await queryClient.cancelQueries({ queryKey: ['host-aliases'] })
					const previous = queryClient.getQueryData<Array<HostAlias>>(['host-aliases'])
					queryClient.setQueryData(['host-aliases'], (old: typeof previous) => {
						if (!old) return [{ hostId: variables.hostId, displayName: variables.displayName }]
						const existing = old.findIndex((a) => a.hostId === variables.hostId)
						if (existing >= 0) {
							const updated = [...old]
							updated[existing] = { hostId: variables.hostId, displayName: variables.displayName }
							return updated
						}
						return [...old, { hostId: variables.hostId, displayName: variables.displayName }]
					})
					return { previous }
				},
				onError: (_err, _vars, context) => {
					if (context?.previous) {
						queryClient.setQueryData(['host-aliases'], context.previous)
					}
				},
				onSettled: () => {
					void queryClient.invalidateQueries({ queryKey: ['host-aliases'] })
				},
			},
			params,
		)
	})
