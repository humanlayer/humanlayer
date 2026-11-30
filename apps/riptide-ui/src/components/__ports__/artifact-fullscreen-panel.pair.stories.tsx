import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import type { SessionArtifact } from '@/utils/sidebar-transforms'

import { ArtifactFullscreenPanel } from '../ArtifactFullscreenPanel'
import { ReactArtifactFullscreenPanel } from './ReactArtifactFullscreenPanel.reference'

const meta = { title: 'Ports/ArtifactFullscreenPanel', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

interface Row {
	id: string
}

const ARTIFACTS: SessionArtifact[] = [
	{ id: 'a1', path: '.humanlayer/tasks/eng-1-demo/notes.txt', categories: ['source'], resourceOwnerUserId: 'user-1' },
	{ id: 'a2', path: '.humanlayer/tasks/eng-1-demo/data.json', categories: ['edited'], resourceOwnerUserId: 'user-1' },
	{ id: 'a3', path: '.humanlayer/tasks/eng-1-demo/plan.md', categories: ['new'], resourceOwnerUserId: 'user-1' },
]

const COMMENTS = [
	{ id: 'c1', artifact_id: 'a1', is_resolved: false, is_deleted: false },
	{ id: 'c2', artifact_id: 'a2', is_resolved: false, is_deleted: false },
]

type Scenario = 'text' | 'json' | 'markdown'

const FIXTURES = {
	text: { fileName: 'notes.txt', content: 'plain text line one\nplain text line two\nfind me in line three\n' },
	json: { fileName: 'data.json', content: '{"name":"riptide","items":[1,2,3],"nested":{"ok":true}}' },
	markdown: {
		fileName: 'plan.md',
		content: '# Release plan\n\nA paragraph with **bold** text and a [link](https://example.com).\n\n- first\n- second\n',
	},
} as const

const idOf = { text: 'a1', json: 'a2', markdown: 'a3' } as const

function collectionOf<Item extends Row>(rows: Item[]) {
	return createCollection<Item, string>({
		id: `artifact-fullscreen-panel-${crypto.randomUUID()}`,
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
}

const staged = () => ({
	sync: {
		artifactCommentsCollection: collectionOf(COMMENTS),
		artifactsMetadataCollection: collectionOf([]),
		sessionsCollection: collectionOf([]),
	},
	internal: { confirmTx: {} },
})

function ReactFrame({ children }: { children: ReactNode }) {
	const [{ sync, internal }] = useState(staged)
	return (
		// SAFETY: a story: the panel reads only the collections staged above.
		<SyncContext.Provider value={sync as never}>
			{/* SAFETY: as above. */}
			<SyncInternalContext.Provider value={internal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortFrame({ children }: { children: ReactNode }) {
	const [{ sync, internal }] = useState(staged)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the panel reads only the collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return children
}

const artifactOf = (scenario: Scenario) => ({
	id: idOf[scenario],
	content: FIXTURES[scenario].content,
	file_name: FIXTURES[scenario].fileName,
	task_slug: 'eng-1-demo',
	storage_type: null,
	last_updated_at: null,
	share_key: null,
	share_enabled: null,
})

const props = (scenario: Scenario) => ({
	artifactId: idOf[scenario],
	taskId: 'task-1',
	resourceOwnerUserId: 'user-1',
	artifact: artifactOf(scenario),
	artifacts: ARTIFACTS,
	onArtifactSelect: noop,
	imageUrl: null,
	isOwner: true,
	viewMode: scenario === 'text' ? ('raw' as const) : ('rendered' as const),
	onViewModeChange: noop,
	onClose: noop,
	hideShareableLinkOption: false,
})

const react = (scenario: Scenario): Story => ({
	render: () => (
		<ReactFrame>
			<ReactArtifactFullscreenPanel {...props(scenario)} />
		</ReactFrame>
	),
})

const port = (scenario: Scenario): Story => ({
	render: () => (
		<PortFrame>
			<ArtifactFullscreenPanel {...props(scenario)} />
		</PortFrame>
	),
})

export const ReactText = react('text')
export const PortText = port('text')

export const ReactJson = react('json')
export const PortJson = port('json')

export const ReactMarkdown = react('markdown')
export const PortMarkdown = port('markdown')
