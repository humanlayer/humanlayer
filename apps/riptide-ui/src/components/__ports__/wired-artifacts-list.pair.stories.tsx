import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { ARTIFACTS_GROUP_BY_TYPE_KEY } from '@/lib/preferences'
import type { SessionArtifact } from '@/utils/sidebar-transforms'

import { WiredArtifactsList } from '../WiredArtifactsList'
import { ReactWiredArtifactsList } from './ReactWiredArtifactsList.reference'

const meta = { title: 'Ports/WiredArtifactsList', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

interface Row {
	id: string
}

const ARTIFACTS: SessionArtifact[] = [
	{
		id: 'a1',
		path: '.humanlayer/tasks/eng-1-demo/01-research.md',
		categories: ['source'],
		resourceOwnerUserId: 'user-1',
		frontmatterType: 'research',
	},
	{
		id: 'a2',
		path: '.humanlayer/tasks/eng-1-demo/02-plan.md',
		categories: ['edited'],
		resourceOwnerUserId: 'user-1',
		frontmatterType: 'plan',
	},
	{
		id: 'a3',
		path: '.humanlayer/tasks/eng-1-demo/notes.md',
		categories: ['new'],
		resourceOwnerUserId: 'user-2',
	},
	{ id: 'a4', path: '.humanlayer/tasks/eng-1-demo/preview.html', categories: ['unreferenced'] },
]

const DELETED: TaskArtifact[] = [
	{
		id: 'd1',
		file_name: 'old-notes.md',
		task_id: 'task-1',
		task_slug: 'eng-1-demo',
		last_updated_at: null,
		resource_owner_user_id: 'user-1',
		share_key: null,
		share_enabled: null,
	},
]

const COMMENTS = [
	{ id: 'c1', artifact_id: 'a1', is_resolved: false, is_deleted: false },
	{ id: 'c2', artifact_id: 'a1', is_resolved: false, is_deleted: false },
	{ id: 'c3', artifact_id: 'a2', is_resolved: false, is_deleted: false },
	{ id: 'c4', artifact_id: 'a3', is_resolved: true, is_deleted: false },
]

function collectionOf<Item extends Row>(rows: Item[]) {
	return createCollection<Item, string>({
		id: `wired-artifacts-list-${crypto.randomUUID()}`,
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
	sync: { artifactCommentsCollection: collectionOf(COMMENTS), artifactsMetadataCollection: collectionOf([]) },
	internal: { confirmTx: {} },
})

interface Variant {
	readonly segmentByReadWriteEdit: boolean
	readonly grouped: boolean
	readonly deleted: TaskArtifact[]
}

const prepare = (variant: Variant) => {
	window.localStorage.setItem(ARTIFACTS_GROUP_BY_TYPE_KEY, JSON.stringify(variant.grouped))
}

function ReactFrame({ children }: { children: ReactNode }) {
	const [{ sync, internal }] = useState(staged)
	return (
		// SAFETY: a story: the list reads only the collections staged above.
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
	// SAFETY: a story: the list reads only the collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return children
}

const Frame = ({ children }: { children: ReactNode }) => (
	<div className="h-[520px] w-[380px] overflow-hidden border border-border/60 bg-background p-2">{children}</div>
)

const props = (variant: Variant) => ({
	artifacts: ARTIFACTS,
	taskId: 'task-1',
	currentUserId: 'user-1',
	deletedArtifacts: variant.deleted,
	segmentByReadWriteEdit: variant.segmentByReadWriteEdit,
	canDeleteAnyArtifact: false,
})

const react = (variant: Variant): Story => ({
	render: () => {
		prepare(variant)
		return (
			<ReactFrame>
				<Frame>
					<ReactWiredArtifactsList
						{...props(variant)}
						onArtifactClick={noop}
						onDeletedArtifactClick={noop}
					/>
				</Frame>
			</ReactFrame>
		)
	},
})

const port = (variant: Variant): Story => ({
	render: () => {
		prepare(variant)
		return (
			<PortFrame>
				<Frame>
					<WiredArtifactsList
						{...props(variant)}
						onArtifactClick={noop}
						onDeletedArtifactClick={noop}
					/>
				</Frame>
			</PortFrame>
		)
	},
})

const DEFAULT: Variant = { segmentByReadWriteEdit: true, grouped: false, deleted: [] }

export const ReactSegmented = react(DEFAULT)
export const PortSegmented = port(DEFAULT)

export const ReactFlat = react({ ...DEFAULT, segmentByReadWriteEdit: false })
export const PortFlat = port({ ...DEFAULT, segmentByReadWriteEdit: false })

export const ReactGrouped = react({ ...DEFAULT, grouped: true })
export const PortGrouped = port({ ...DEFAULT, grouped: true })

export const ReactWithTrash = react({ ...DEFAULT, deleted: DELETED })
export const PortWithTrash = port({ ...DEFAULT, deleted: DELETED })
