import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useArtifactSharingDialogStore } from '@/hooks/stores/artifactSharingDialogStore'

import { ArtifactSharingDialogHost } from '../ArtifactSharingDialogHost'
import { ArtifactSharingDialogHost as ArtifactSharingDialogHostPort } from '../ArtifactSharingDialogHost.ui'

const meta = { title: 'Ports/ArtifactSharingDialogHost', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const TASK_ID = 'task-1'
const ARTIFACT_ID = 'artifact-1'
const noop = () => {}

const artifact = (shared: boolean) => ({
	id: ARTIFACT_ID,
	task_id: TASK_ID,
	file_name: 'design-notes.md',
	share_enabled: shared,
	public_permission: 'comment',
	share_key: shared ? 'share-key-1' : null,
})

function collectionOf<Row extends { id: string }>(rows: Row[]) {
	return createCollection<Row, string>({
		id: `artifact-sharing-host-${crypto.randomUUID()}`,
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

// What the host reads of the sync context and of its internals, and the dialog store it follows.
function useStaged(shared: boolean) {
	const [staged] = useState(() => {
		useArtifactSharingDialogStore.setState({ target: { artifactId: ARTIFACT_ID, source: 'artifact-list' }, open: true })
		return {
			sync: {
				artifactsMetadataCollection: collectionOf([artifact(shared)]),
				tasksCollection: collectionOf([{ id: TASK_ID, resource_owner_user_id: 'owner-1' }]),
				taskOrganizationAclsCollection: collectionOf([{ id: 'org-acl-1', task_id: TASK_ID, permission_level: 'edit' }]),
				taskUserAclsCollection: collectionOf([]),
			},
			internal: {
				confirmTx: { taskOrganizationAcls: noop, taskUserAcls: noop, artifactsMetadata: noop },
			},
		}
	})
	return staged
}

function ReactHost({ shared }: { shared: boolean }) {
	const { sync, internal } = useStaged(shared)
	return (
		// SAFETY: a story: the host reads only the collections and confirmations staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>
				<ArtifactSharingDialogHost />
			</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortHost({ shared }: { shared: boolean }) {
	const { sync, internal } = useStaged(shared)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the port reads only the collections and confirmations staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return <Island component={ArtifactSharingDialogHostPort} props={{}} />
}

const Frame = ({ children }: { children: ReactNode }) => <div className="h-[640px] w-[800px]">{children}</div>

export const ReactPrivate: Story = {
	render: () => (
		<Frame>
			<ReactHost shared={false} />
		</Frame>
	),
}
export const PortPrivate: Story = {
	render: () => (
		<Frame>
			<PortHost shared={false} />
		</Frame>
	),
}

export const ReactShared: Story = {
	render: () => (
		<Frame>
			<ReactHost shared />
		</Frame>
	),
}
export const PortShared: Story = {
	render: () => (
		<Frame>
			<PortHost shared />
		</Frame>
	),
}
