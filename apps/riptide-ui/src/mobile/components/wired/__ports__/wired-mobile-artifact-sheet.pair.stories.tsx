import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import type { AnchorV2 } from '@humanlayer/ui/artifact-viewer-v2'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import type { MobileArtifactItem } from '@/mobile/components/pure/MobileArtifactSheet'

import { WiredMobileArtifactSheet as WiredMobileArtifactSheetUi } from '../WiredMobileArtifactSheet.ui'
import { WiredMobileArtifactSheet } from '../WiredMobileArtifactSheet'

const meta = { title: 'Ports/WiredMobileArtifactSheet', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = async () => {}

const ARTIFACTS: MobileArtifactItem[] = [
	{ artifactId: 'art-1', filename: '.humanlayer/tasks/demo/03-design-discussion.md', category: 'edited' },
	{ artifactId: 'art-2', filename: '.humanlayer/tasks/demo/notes.txt', category: 'new' },
	{ artifactId: 'art-3', filename: '.humanlayer/tasks/demo/source.md', category: 'source', hasUnreadComments: true },
]

const MARKDOWN = `# Design discussion

First paragraph of the design.

Second paragraph

- one
- two
`

const anchor: AnchorV2 = {
	v: 2,
	scope: 'block',
	selectedText: 'Second paragraph',
	start: {
		blockType: 'paragraph',
		blockText: 'Second paragraph',
		previousBlockText: 'First paragraph of the design.',
		nextBlockText: null,
		offset: 0,
	},
	end: {
		blockType: 'paragraph',
		blockText: 'Second paragraph',
		previousBlockText: 'First paragraph of the design.',
		nextBlockText: null,
		offset: 16,
	},
}

const comment = (id: string, overrides: Partial<ArtifactComment> = {}): ArtifactComment => ({
	id,
	organization_id: 'org',
	resource_owner_user_id: 'owner',
	task_id: 'task',
	created_by_user_id: 'user-2',
	reply_to_comment_id: null,
	created_at: 100n,
	updated_at: 100n,
	content_text: 'Can we say more about this?',
	content_json: null,
	artifact_id: 'art-1',
	created_at_artifact_version_id: null,
	commented_upon_block_text: null,
	previous_block_text: null,
	next_block_text: null,
	anchor_json: anchor,
	kind: 'comment',
	is_resolved: false,
	resolved_by_user_id: null,
	is_deleted: false,
	created_by_agent: false,
	...overrides,
})

function collectionOf<Item extends { id: string }>(rows: Item[]) {
	return createCollection<Item, string>({
		id: `wired-mobile-artifact-sheet-${crypto.randomUUID()}`,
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

function useStaged(comments: ArtifactComment[]) {
	const [staged] = useState(() => ({
		sync: {
			artifactCommentsCollection: collectionOf(comments),
			artifactsMetadataCollection: collectionOf([
				{ id: 'art-1', task_id: 'task', resource_owner_user_id: 'owner' },
			]),
		},
		internal: { confirmTx: { artifactComments: noop } },
	}))
	return staged
}

function ReactFrame({ comments, children }: { comments: ArtifactComment[]; children: ReactNode }) {
	const { sync, internal } = useStaged(comments)
	return (
		// SAFETY: a story: the sheet reads only the collections staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortFrame({ comments, children }: { comments: ArtifactComment[]; children: ReactNode }) {
	const { sync, internal } = useStaged(comments)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the sheet reads only the collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return children
}

interface Scene {
	readonly selectedArtifactId: string | null
	readonly content?: string
	readonly viewMode: 'rendered' | 'raw'
	readonly comments: ArtifactComment[]
}

const react = (scene: Scene): Story => ({
	render: () => (
		<ReactFrame comments={scene.comments}>
			<WiredMobileArtifactSheet
				isOpen
				onOpenChange={() => {}}
				artifacts={ARTIFACTS}
				selectedArtifactId={scene.selectedArtifactId}
				selectedArtifactContent={scene.content}
				viewMode={scene.viewMode}
				onViewModeChange={() => {}}
				onArtifactSelect={() => {}}
				onArtifactClose={() => {}}
				onSendToSession={() => 'sent'}
			/>
		</ReactFrame>
	),
})

const port = (scene: Scene): Story => ({
	render: () => (
		<PortFrame comments={scene.comments}>
			<Island
				component={WiredMobileArtifactSheetUi}
				props={{
					isOpen: true,
					artifacts: ARTIFACTS,
					selectedArtifactId: scene.selectedArtifactId,
					selectedArtifactContent: scene.content,
					viewMode: scene.viewMode,
					onSendToSession: () => 'sent',
				}}
			/>
		</PortFrame>
	),
})

const list: Scene = { selectedArtifactId: null, viewMode: 'rendered', comments: [] }
const rendered: Scene = { selectedArtifactId: 'art-1', content: MARKDOWN, viewMode: 'rendered', comments: [] }
const commented: Scene = {
	selectedArtifactId: 'art-1',
	content: MARKDOWN,
	viewMode: 'rendered',
	comments: [comment('c-1'), comment('c-2', { reply_to_comment_id: 'c-1', anchor_json: null, content_text: 'Yes.' })],
}
const raw: Scene = { selectedArtifactId: 'art-1', content: MARKDOWN, viewMode: 'raw', comments: [] }
const text: Scene = { selectedArtifactId: 'art-2', content: 'plain text notes\nsecond line', viewMode: 'rendered', comments: [] }
const loading: Scene = { selectedArtifactId: 'art-1', viewMode: 'rendered', comments: [] }

export const ReactList = react(list)
export const PortList = port(list)
export const ReactRendered = react(rendered)
export const PortRendered = port(rendered)
export const ReactCommented = react(commented)
export const PortCommented = port(commented)
export const ReactRaw = react(raw)
export const PortRaw = port(raw)
export const ReactText = react(text)
export const PortText = port(text)
export const ReactLoading = react(loading)
export const PortLoading = port(loading)
