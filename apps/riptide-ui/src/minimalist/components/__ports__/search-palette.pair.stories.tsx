import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react'
import { createCollection } from '@tanstack/db'
import { useQueryClient } from '@tanstack/react-query'
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	RouterProvider,
} from '@tanstack/react-router'
import { useAuth } from '@workos-inc/authkit-react'
import { createContext, type ReactNode, use, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useMountEffect } from '@/hooks/useMountEffect'
import { SearchPalette } from '@/minimalist/components/SearchPalette'
import { MinimalistPortalContext } from '@/minimalist/lib/portal'
import { UiProvider, useUi } from '@/minimalist/lib/ui-state'
import { useRiptideApi } from '@/orpc/client'
import { projectsV2ListQuery } from '@/queries/projects-v2'
import '@/minimalist/styles.css'

import { SearchPalettePairDemo } from './search-palette.pair.ui'

const meta = { title: 'Ports/SearchPalette', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const Frame = ({ children }: { children: ReactNode }) => {
	const [portal, setPortal] = useState<HTMLDivElement | null>(null)
	return (
		<div className="minimalist-ui" style={{ width: 760, height: 460, position: 'relative' }}>
			<MinimalistPortalContext.Provider value={portal}>{children}</MinimalistPortalContext.Provider>
			<div ref={setPortal} />
		</div>
	)
}

const emptyCollection = () =>
	createCollection<{ id: string }, string>({
		id: `search-palette-${crypto.randomUUID()}`,
		getKey: (row) => row.id,
		startSync: true,
		sync: {
			sync: ({ begin, commit, markReady }) => {
				begin()
				commit()
				markReady()
			},
		},
	})

const useStagedSync = () => {
	const [sync] = useState(() => ({
		tasksCollection: emptyCollection(),
		sessionsCollection: emptyCollection(),
		onlineHostsCollection: emptyCollection(),
		taskWorkspaceSetupForHostCollection: emptyCollection(),
		artifactsMetadataCollection: emptyCollection(),
		taskOrganizationAclsCollection: emptyCollection(),
		taskUserAclsCollection: emptyCollection(),
		queuedMessagesCollection: emptyCollection(),
	}))
	return sync
}

function WithSync({ children, port = false }: { children: ReactNode; port?: boolean }) {
	const sync = useStagedSync()
	const queryClient = useQueryClient()
	const { queryClient: api } = useRiptideApi()
	useState(() => {
		queryClient.setQueryData(projectsV2ListQuery(api).queryKey, { projects: [] })
		queryClient.setQueryData(['projects', 'v2', 'archived'], { projects: [] })
		return null
	})
	// The preview's publisher stages the real sync again whenever auth changes: this renders after it and stages the story's.
	useAuth()
	const internal = { confirmTx: {} }
	if (port) {
		// SAFETY: a story: the ports read only the collections staged above.
		stageBridge(SyncBridge, sync as never)
		// SAFETY: as above.
		stageBridge(SyncInternalBridge, internal as never)
	}
	return (
		// SAFETY: a story: the React hooks read only what is staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

// The preview's router never renders a match, and `useParams` needs one around the component: this router renders the
// story's content as its index route, as the app renders the palette inside its routes.
const StoryContent = createContext<ReactNode>(null)
const rootRoute = createRootRoute({ component: () => <Outlet /> })
const indexRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: '/',
	component: () => <>{use(StoryContent)}</>,
})
const matchedRouter = createRouter({
	routeTree: rootRoute.addChildren([indexRoute]),
	history: createMemoryHistory({ initialEntries: ['/'] }),
})

function WithMatchedRouter({ children }: { children: ReactNode }) {
	return (
		<StoryContent.Provider value={children}>
			<RouterProvider router={matchedRouter} />
		</StoryContent.Provider>
	)
}

function OpenSearch() {
	const { setSearchOpen } = useUi()
	useMountEffect(() => setSearchOpen(true))
	return null
}

export const ReactSearchPalette: Story = {
	render: () => (
		<Frame>
			<WithMatchedRouter>
				<WithSync>
					<UiProvider>
						<div className="app" style={{ width: '100%', height: '100%' }}>
							<OpenSearch />
							<SearchPalette />
						</div>
					</UiProvider>
				</WithSync>
			</WithMatchedRouter>
		</Frame>
	),
}

export const PortSearchPalette: Story = {
	render: () => (
		<Frame>
			<WithSync port>
				<div className="app" style={{ width: '100%', height: '100%' }}>
					<Island component={SearchPalettePairDemo} props={{}} />
				</div>
			</WithSync>
		</Frame>
	),
}
