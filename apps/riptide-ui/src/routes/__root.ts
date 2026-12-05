import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext } from '@tanstack/react-router'

import type { PreloadService } from '@/services/preload-service'

interface MyRouterContext {
	queryClient: QueryClient
	preloadService: PreloadService | null
}

export const Route = createRootRouteWithContext<MyRouterContext>()({})
