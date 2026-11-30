import { createMemoryHistory, createRouter } from '@tanstack/react-router'
import { expect, it } from 'vitest'

import { routeTree } from '@/routeTree.gen'

import { routeDraws } from './routes.ui'

it('has one entry for every route of the generated tree, and no other', () => {
	const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ['/'] }) })
	expect([...routeDraws.keys()].sort()).toEqual(Object.keys(router.routesById).sort())
})
