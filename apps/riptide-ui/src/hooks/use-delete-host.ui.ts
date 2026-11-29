import { Effect } from 'effect'

import { mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { logger } from '@/lib/logger'

// `useDeleteHost()`'s `mutateAsync`, for a Command body. The error copy is the hook file's `getDeleteHostErrorDescription`
// (import it from `./use-delete-host`); the surface that owns the copy shows it from this Effect's failure.
//   deleteHost({ hostId }).pipe(Effect.match({ onSuccess: ..., onFailure: (error) => ...getDeleteHostErrorDescription(error) }))
export const deleteHost = (params: { hostId: string }) =>
	Effect.suspend(() => {
		const { client } = readApi()
		const queryClient = readQueryClient()
		return mutate(
			{
				// An uncertain transport response is not safe to retry automatically.
				retry: false,
				// The settings surface owns error copy, including expected stale-target rejections.
				mutationFn: (variables: { hostId: string }) =>
					client.hosts.delete(variables, { context: { silent: true } }),
				onSettled: async () => {
					// Refresh stale targets on rejection too. Cache failures must never turn a committed
					// deletion into a mutation error (or mask the original RPC rejection).
					const results = await Promise.allSettled([
						queryClient.invalidateQueries({ queryKey: ['sync', 'onlineHosts'] }),
						queryClient.invalidateQueries({ queryKey: ['host-aliases'] }),
					])
					for (const result of results) {
						if (result.status === 'rejected') {
							logger.warn('Could not refresh host caches after deletion', result.reason)
						}
					}
				},
			},
			params,
		)
	})
