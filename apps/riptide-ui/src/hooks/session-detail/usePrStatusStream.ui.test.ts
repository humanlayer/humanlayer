import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { QueryClient } from '@tanstack/react-query'
import { Effect, Stream } from 'effect'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { ApiBridge, AuthBridge, QueryClientBridge } from '@/effect-ui/bridge-keys'
import type { readApi } from '@/effect-ui/query.ui'

import { prStatusStream } from './usePrStatusStream.ui'

const db = vi.hoisted(() => ({ preload: vi.fn(), close: vi.fn() }))

vi.mock('@/collections/stream/pr-status', () => ({
	createPrStatusStreamDB: () => ({ ...db, offset: '0', stream: { url: 'http://stream' }, collections: {} }),
}))

const input = { scope: { taskId: '00000000-0000-4000-8000-000000000001' }, repoFullName: 'acme/app', branch: 'main' }

const stage = (ensure: () => Promise<unknown>) => {
	const queryClient = new QueryClient()
	const api = {
		queryClient: {
			integrations: {
				github: {
					pullRequests: {
						ensureStream: { queryOptions: () => ({ queryKey: ['ensure-stream'], queryFn: ensure }) },
					},
				},
			},
		},
		authScope: { userId: 'u', organizationId: 'o' },
	}
	// SAFETY: the port reads only `queryClient.integrations.github.pullRequests.ensureStream`, which the stand-in has.
	stageBridge(ApiBridge, api as unknown as ReturnType<typeof readApi>)
	stageBridge(QueryClientBridge, queryClient)
	// SAFETY: the port reads only `isLoading` and `getAccessToken` from the AuthKit value.
	stageBridge(AuthBridge, { isLoading: false, getAccessToken: () => Promise.resolve('token') } as never)
	return queryClient
}

let queryClient: QueryClient | undefined
beforeEach(() => {
	db.preload.mockReset()
	db.close.mockReset()
})
afterEach(() => {
	queryClient?.clear()
})

const firstSettled = () =>
	Effect.runPromise(
		prStatusStream(input).pipe(
			Stream.filter((result) => result.status !== 'hydrating'),
			Stream.take(1),
			Stream.runCollect,
		),
	)

it('is unavailable when the stream cannot be ensured', async () => {
	queryClient = stage(() => Promise.reject(new Error('503')))
	const [result] = await firstSettled()
	expect(result).toMatchObject({ available: false, status: 'unavailable' })
})

it('is unavailable, and closes the stream, when its preload fails', async () => {
	queryClient = stage(() =>
		Promise.resolve({ streamPath: '/s', repoFullName: 'acme/app', branch: 'main', hasPullRequest: true }),
	)
	db.preload.mockRejectedValue(new Error('no stream'))
	const [result] = await firstSettled()
	expect(result).toMatchObject({ available: false, status: 'unavailable' })
	expect(db.preload).toHaveBeenCalledTimes(1)
	expect(db.close).toHaveBeenCalled()
})
