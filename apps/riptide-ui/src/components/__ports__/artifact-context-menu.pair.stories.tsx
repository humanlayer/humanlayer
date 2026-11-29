import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { ArtifactContextMenu } from '../ArtifactContextMenu'
import { ArtifactContextMenuDemo } from './artifact-context-menu.pair.ui'

const meta = { title: 'Ports/ArtifactContextMenu', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

function emptyCollection() {
	return createCollection<{ id: string }, string>({
		id: `artifact-context-menu-${crypto.randomUUID()}`,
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
}

// What the menu reads of the sync context and of its internals: the collections the delete writes and the live query reads.
function useStaged() {
	const [staged] = useState(() => {
		useSettingsStore.setState({ confirmBeforeDeletingArtifacts: true })
		return {
			sync: { artifactsMetadataCollection: emptyCollection(), sessionsCollection: emptyCollection() },
			internal: { confirmTx: { artifactsMetadata: noop } },
		}
	})
	return staged
}

const Frame = ({ children }: { children: ReactNode }) => <div className="relative h-[320px] w-72 border">{children}</div>

function ReactMenu({ artifactId, canDelete }: { artifactId?: string; canDelete: boolean }) {
	const { sync, internal } = useStaged()
	return (
		// SAFETY: a story: the menu reads only the collections and confirmations staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>
				<Frame>
					<ArtifactContextMenu
						artifactId={artifactId}
						taskId="task-1"
						fileName="design-notes.md"
						filePath=".humanlayer/tasks/demo/design-notes.md"
						shareEnabled={false}
						isOwner
						canDelete={canDelete}
					>
						<button type="button" className="w-full truncate px-2 py-1 text-left text-sm">
							design-notes.md
						</button>
					</ArtifactContextMenu>
				</Frame>
			</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortMenu({ artifactId, canDelete }: { artifactId?: string; canDelete: boolean }) {
	const { sync, internal } = useStaged()
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the port reads only the collections and confirmations staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return (
		<Frame>
			<Island component={ArtifactContextMenuDemo} props={{ artifactId, canDelete }} />
		</Frame>
	)
}

export const ReactCloud: Story = { render: () => <ReactMenu artifactId="artifact-1" canDelete /> }
export const PortCloud: Story = { render: () => <PortMenu artifactId="artifact-1" canDelete /> }

export const ReactCloudNoDelete: Story = { render: () => <ReactMenu artifactId="artifact-1" canDelete={false} /> }
export const PortCloudNoDelete: Story = { render: () => <PortMenu artifactId="artifact-1" canDelete={false} /> }
