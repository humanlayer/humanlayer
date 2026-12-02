import { Effect } from 'effect'

import { mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'

export const ONLINE_HOSTS_SYNC_QUERY_KEY = ['sync', 'onlineHosts'] as const

// `useRequestHostUpdate()`'s `mutateAsync`, for a Command body. It refreshes the online hosts on success.
export const requestHostUpdate = (params: { hostId: string; version: string }) =>
	Effect.suspend(() => {
		const { client } = readApi()
		return mutate(
			{
				mutationFn: async (variables: { hostId: string; version: string }) =>
					client.hosts.update.request(variables),
				onSuccess: () => readQueryClient().invalidateQueries({ queryKey: ONLINE_HOSTS_SYNC_QUERY_KEY }),
			},
			params,
		)
	})
