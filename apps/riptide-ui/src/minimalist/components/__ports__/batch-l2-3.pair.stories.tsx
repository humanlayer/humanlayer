import { Island } from '@humanlayer/ui/effect-ui/Island'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react'
import { createCollection } from '@tanstack/db'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { ArtifactsPage } from '@/minimalist/components/ArtifactsPage'
import { SidePanel } from '@/minimalist/components/SidePanel'
import { UiProvider } from '@/minimalist/lib/ui-state'
import { useRiptideApi } from '@/orpc/client'
import { projectsV2ListQuery } from '@/queries/projects-v2'
import '@/minimalist/styles.css'

import { ArtifactsPagePairDemo, PANEL_ARTIFACTS, PANEL_TASK, SidePanelPairDemo } from './batch-l2-3.pair.ui'

const meta = { title: 'Ports/BatchL23', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const Frame = ({ children }: { children: ReactNode }) => (
	<div className="minimalist-ui" style={{ width: 760, height: 360, position: 'relative' }}>
		<UiProvider>{children}</UiProvider>
	</div>
)

const collectionOf = <Row extends { id: string }>(rows: Row[]) =>
	createCollection<Row, string>({
		id: `batch-l2-3-${crypto.randomUUID()}`,
		getKey: (row) => row.id,
		startSync: true,
		sync: {
			sync: ({ begin, write, commit, markReady }) => {
				begin()
				for (const row of rows) {
					write({ type: 'insert', value: row })
				}
				commit()
				markReady()
			},
		},
	})

const documentRow = (artifact: (typeof PANEL_ARTIFACTS)[number]) => ({
	...artifact,
	content: `# ${artifact.file_name}\n\nFirst paragraph of the document.\n\nSecond paragraph.`,
	is_deleted: false,
	frontmatter: null,
})

const useStagedSync = () => {
	const [sync] = useState(() => ({
		artifactsCollection: collectionOf(PANEL_ARTIFACTS.map(documentRow)),
		tasksCollection: collectionOf([] as { id: string }[]),
		sessionsCollection: collectionOf([] as { id: string }[]),
		onlineHostsCollection: collectionOf([] as { id: string }[]),
		artifactsMetadataCollection: collectionOf(PANEL_ARTIFACTS.map(documentRow)),
		artifactCommentsCollection: collectionOf([] as { id: string }[]),
	}))
	return sync
}

// What the query cache holds for the minimalist data: no projects.
function useSeededQueries() {
	const queryClient = useQueryClient()
	const { queryClient: api } = useRiptideApi()
	useState(() => {
		queryClient.setQueryData(projectsV2ListQuery(api).queryKey, { projects: [] })
		queryClient.setQueryData(['projects', 'v2', 'archived'], { projects: [] })
		return null
	})
}

function WithSync({ children }: { children: ReactNode }) {
	const sync = useStagedSync()
	useSeededQueries()
	// The preview's publisher stages the real sync again whenever auth changes: this renders after it and stages the story's.
	useAuth()
	const internal = { confirmTx: { artifactComments: () => Promise.resolve() } }
	// The ported parts inside a React story (the share control) read the bridge too, so both sides stage it.
	// SAFETY: a story: the ports read only the collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return (
		// SAFETY: a story: the React hooks read only what is staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

// Without a signed-in user the task tree is empty, so the page shows its empty state.
export const ReactArtifactsEmpty: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<div className="app" style={{ width: '100%', height: '100%' }}>
					<ArtifactsPage />
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortArtifactsEmpty: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<div className="app" style={{ width: '100%', height: '100%' }}>
					<Island component={ArtifactsPagePairDemo} props={{}} />
				</div>
			</WithSync>
		</Frame>
	),
}

const noop = () => undefined

export const ReactPanelEmpty: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<div className="app" style={{ width: '100%', height: '100%', display: 'flex' }}>
					<SidePanel task={PANEL_TASK} preferred={null} requested={null} sessionId="session" artifacts={[]} onClose={noop} />
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortPanelEmpty: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<div className="app" style={{ width: '100%', height: '100%', display: 'flex' }}>
					<Island component={SidePanelPairDemo} props={{ artifacts: [] }} />
				</div>
			</WithSync>
		</Frame>
	),
}

export const ReactPanelDocuments: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<div className="app" style={{ width: '100%', height: '100%', display: 'flex' }}>
					<SidePanel
						task={PANEL_TASK}
						preferred={null}
						requested={null}
						sessionId="session"
						artifacts={PANEL_ARTIFACTS}
						onClose={noop}
					/>
				</div>
			</WithSync>
		</Frame>
	),
}
export const PortPanelDocuments: Story = {
	render: () => (
		<Frame>
			<WithSync>
				<div className="app" style={{ width: '100%', height: '100%', display: 'flex' }}>
					<Island component={SidePanelPairDemo} props={{ artifacts: PANEL_ARTIFACTS }} />
				</div>
			</WithSync>
		</Frame>
	),
}
