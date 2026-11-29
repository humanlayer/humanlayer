import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useState } from 'react'

import { SyncContext } from '@/components/providers/SyncContext'
import type { SyncContextValue } from '@/components/providers/SyncProvider'
import { SyncBridge } from '@/effect-ui/bridge-keys'

import { FileMentionDropdown as ReactFileMentionDropdown } from '../FileMentionDropdown'
import { FileMentionDropdown as PortFileMentionDropdown } from '../FileMentionDropdown.ui'

const meta = { title: 'Ports/FileMentionDropdown', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const TASK_ID = 'task-1'

const artifactRow = (id: string, fileName: string, updatedAt: bigint) => ({
	id,
	file_name: fileName,
	task_id: TASK_ID,
	task_slug: 'fix-the-build',
	last_updated_at: updatedAt,
	resource_owner_user_id: null,
	share_key: null,
	share_enabled: null,
	frontmatter: null,
	is_deleted: false,
})

const ROWS = [
	artifactRow('a1', 'plan.md', 3n),
	artifactRow('a2', 'project-plan.md', 2n),
	artifactRow('a3', 'research-notes.md', 1n),
]

function artifactsCollection() {
	return createCollection<(typeof ROWS)[number], string>({
		id: `file-mention-artifacts-${crypto.randomUUID()}`,
		getKey: (row) => row.id,
		startSync: true,
		sync: {
			sync: ({ begin, write, commit, markReady }) => {
				begin()
				for (const row of ROWS) {
					write({ type: 'insert', value: row })
				}
				commit()
				markReady()
			},
		},
	})
}

interface Variant {
	query: string
	taskId: string | null
	workingDirectory?: string | null
	isHostOffline?: boolean
	isRemoteHost?: boolean
}

const Frame = ({ children }: { children: React.ReactNode }) => (
	<div className="w-[420px] rounded border bg-background font-mono">{children}</div>
)

function ReactDropdown({ variant }: { variant: Variant }) {
	const [collection] = useState(artifactsCollection)
	// SAFETY: a story: the component reads only the artifacts metadata collection of the sync context.
	const sync = { artifactsMetadataCollection: collection } as unknown as SyncContextValue
	return (
		<SyncContext.Provider value={sync}>
			<Frame>
				<ReactFileMentionDropdown {...variant} command={() => undefined} />
			</Frame>
		</SyncContext.Provider>
	)
}

function PortDropdown({ variant }: { variant: Variant }) {
	const [collection] = useState(artifactsCollection)
	const [keyHandle] = useState(() => ({ current: null }))
	// The preview's publisher stages the sync context again when it renders: this renders after it and stages the story's.
	// SAFETY: a story: the port reads only the artifacts metadata collection of the sync context.
	stageBridge(SyncBridge, { artifactsMetadataCollection: collection } as never)
	return (
		<Frame>
			<Island component={PortFileMentionDropdown} props={{ ...variant, keyHandle }} />
		</Frame>
	)
}

const ARTIFACTS: Variant = { query: '', taskId: TASK_ID }
const FILTERED: Variant = { query: 'pl', taskId: TASK_ID }
const NO_MATCHES: Variant = { query: 'zzz', taskId: TASK_ID }
const NO_TASK: Variant = { query: '', taskId: null }
const OFFLINE: Variant = { query: '', taskId: TASK_ID, isHostOffline: true }
const REMOTE: Variant = { query: '', taskId: TASK_ID, isRemoteHost: true }
const FILES: Variant = { query: '', taskId: TASK_ID, workingDirectory: '/Users/dev/code/acme' }

export const ReactArtifacts: Story = { render: () => <ReactDropdown variant={ARTIFACTS} /> }
export const PortArtifacts: Story = { render: () => <PortDropdown variant={ARTIFACTS} /> }
export const ReactFiltered: Story = { render: () => <ReactDropdown variant={FILTERED} /> }
export const PortFiltered: Story = { render: () => <PortDropdown variant={FILTERED} /> }
export const ReactNoMatches: Story = { render: () => <ReactDropdown variant={NO_MATCHES} /> }
export const PortNoMatches: Story = { render: () => <PortDropdown variant={NO_MATCHES} /> }
export const ReactNoTask: Story = { render: () => <ReactDropdown variant={NO_TASK} /> }
export const PortNoTask: Story = { render: () => <PortDropdown variant={NO_TASK} /> }
export const ReactHostOffline: Story = { render: () => <ReactDropdown variant={OFFLINE} /> }
export const PortHostOffline: Story = { render: () => <PortDropdown variant={OFFLINE} /> }
export const ReactRemoteHost: Story = { render: () => <ReactDropdown variant={REMOTE} /> }
export const PortRemoteHost: Story = { render: () => <PortDropdown variant={REMOTE} /> }
export const ReactFilesSection: Story = { render: () => <ReactDropdown variant={FILES} /> }
export const PortFilesSection: Story = { render: () => <PortDropdown variant={FILES} /> }
