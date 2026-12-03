import { announceBridge, stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router'
import { Effect, Fiber, Stream } from 'effect'
import { expect, it } from 'vitest'

import { RouterBridge } from './bridge-keys'
import { hrefOf, navigate, pathnameStream, pathParamStream, routerStateStream, searchParamStream } from './router.ui'

// Streams start on Effect's scheduler: give them a few macrotasks.
const tick = () => new Promise((resolve) => setTimeout(resolve, 10))
// CI runners can be slow to subscribe: wait for the condition, not a fixed time.
const until = async (check: () => boolean) => {
	for (let tries = 0; tries < 400 && !check(); tries++) {
		await new Promise((resolve) => setTimeout(resolve, 5))
	}
}

const rootRoute = createRootRoute()
const tasksRoute = createRoute({ getParentRoute: () => rootRoute, path: '/tasks' })
const taskRoute = createRoute({ getParentRoute: () => rootRoute, path: '/tasks/$taskId' })
const router = createRouter({
	routeTree: rootRoute.addChildren([tasksRoute, taskRoute]),
	history: createMemoryHistory({ initialEntries: ['/tasks?tab=open'] }),
})

const collect = <A>(stream: Stream.Stream<A>) => {
	const values: A[] = []
	const fiber = Effect.runFork(stream.pipe(Stream.runForEach((value) => Effect.sync(() => values.push(value)))))
	return { values, stop: () => Effect.runPromise(Fiber.interrupt(fiber)) }
}

it('selects primitives from the router state and emits only when the selection changes', async () => {
	// SAFETY: a test router over a two-route tree stands in for the app's registered router.
	stageBridge(RouterBridge, router as never)
	announceBridge()
	await router.load()

	const pathname = collect(pathnameStream())
	const tab = collect(searchParamStream('tab'))
	const taskId = collect(pathParamStream('taskId'))
	const matchCount = collect(routerStateStream((state) => state.matches.length))
	await until(() => [pathname, tab, taskId, matchCount].every((c) => c.values.length >= 1))
	expect(pathname.values).toEqual(['/tasks'])
	expect(tab.values).toEqual(['open'])
	expect(taskId.values).toEqual([undefined])

	await Effect.runPromise(navigate({ to: '/tasks/$taskId', params: { taskId: 't1' } }))
	await until(() => pathname.values.length >= 2 && tab.values.length >= 2 && taskId.values.length >= 2)
	expect(pathname.values).toEqual(['/tasks', '/tasks/t1'])
	expect(tab.values).toEqual(['open', undefined])
	expect(taskId.values).toEqual([undefined, 't1'])
	expect(matchCount.values.at(-1)).toBe(2)

	expect(hrefOf({ to: '/tasks', search: { tab: 'done' } })).toBe('/tasks?tab=done')
	await Promise.all([pathname.stop(), tab.stop(), taskId.stop(), matchCount.stop()])
})
