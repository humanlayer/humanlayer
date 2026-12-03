import { announceBridge, stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { QueryClient, type QueryObserverResult } from '@tanstack/query-core'
import { Effect, Fiber, Stream } from 'effect'
import { expect, it } from 'vitest'

import { QueryClientBridge } from './bridge-keys'
import { mutate, queryStream } from './query.ui'

// Streams start on Effect's scheduler: give them a few macrotasks.
// CI runners can be slow to subscribe: wait for the condition, not a fixed time.
const until = async (check: () => boolean) => {
	for (let tries = 0; tries < 400 && !check(); tries++) {
		await new Promise((resolve) => setTimeout(resolve, 5))
	}
}

it('emits the query result now and after every change', async () => {
	const queryClient = new QueryClient()
	stageBridge(QueryClientBridge, queryClient)
	announceBridge()
	let answer = 41
	const results: QueryObserverResult<number>[] = []
	const fiber = Effect.runFork(
		queryStream({ queryKey: ['answer'], queryFn: async () => ++answer }).pipe(
			Stream.runForEach((result) => Effect.sync(() => results.push(result))),
		),
	)
	await until(() => results.at(-1)?.data === 42)
	// The first read is the pending query unless the fetch already settled (only the latest value is kept).
	expect(['pending', 'success']).toContain(results[0]?.status)
	expect(results.at(-1)?.data).toBe(42)

	await queryClient.invalidateQueries({ queryKey: ['answer'] })
	await until(() => results.at(-1)?.data === 43)
	expect(results.at(-1)?.data).toBe(43)
	await Effect.runPromise(Fiber.interrupt(fiber))
})

it('runs a mutation as an Effect and fails with its error', async () => {
	stageBridge(QueryClientBridge, new QueryClient())
	const doubled = await Effect.runPromise(mutate({ mutationFn: async (n: number) => n * 2 }, 21))
	expect(doubled).toBe(42)
	const failed = await Effect.runPromise(
		Effect.flip(
			mutate<number, Error, number>(
				{
					mutationFn: async () => {
						throw new Error('nope')
					},
				},
				1,
			),
		),
	)
	expect(failed.message).toBe('nope')
})
