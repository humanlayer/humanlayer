import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'

import { PermissionsDialog } from '../PermissionsDialog'
import { PermissionsDialog as PermissionsDialogPort } from '../PermissionsDialog.ui'

const meta = { title: 'Ports/PermissionsDialog', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const TASK_ID = 'task-1'
const noop = () => {}

const orgAcl = { id: 'org-acl-1', task_id: TASK_ID, permission_level: 'edit' }
const userAcls = [
	{ id: 'user-acl-1', task_id: TASK_ID, subject_user_id: 'b7d1c1f2-0000-4000-8000-000000000001', permission_level: 'read' },
	{ id: 'user-acl-2', task_id: TASK_ID, subject_user_id: 'c8e2d2a3-0000-4000-8000-000000000002', permission_level: 'edit' },
]

function collectionOf<Row extends { id: string }>(rows: Row[]) {
	return createCollection<Row, string>({
		id: `permissions-dialog-${crypto.randomUUID()}`,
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

// What the dialog reads of the sync context and of its internals: the two ACL collections, and the confirmations the
// sharing actions are built around.
function useStagedSync(withUsers: boolean) {
	const [staged] = useState(() => ({
		sync: {
			taskOrganizationAclsCollection: collectionOf([orgAcl]),
			taskUserAclsCollection: collectionOf(withUsers ? userAcls : []),
			tasksCollection: collectionOf([]),
			artifactsMetadataCollection: collectionOf([]),
		},
		internal: {
			confirmTx: { taskOrganizationAcls: noop, taskUserAcls: noop, artifactsMetadata: noop },
		},
	}))
	return staged
}

function ReactDialog({ withUsers }: { withUsers: boolean }) {
	const { sync, internal } = useStagedSync(withUsers)
	return (
		// SAFETY: a story: the dialog reads only the collections and confirmations staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>
				<PermissionsDialog taskId={TASK_ID} isOpen onOpenChange={noop} />
			</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortDialog({ withUsers }: { withUsers: boolean }) {
	const { sync, internal } = useStagedSync(withUsers)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the port reads only the collections and confirmations staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return <Island component={PermissionsDialogPort} props={{ taskId: TASK_ID, isOpen: true }} onEmit={noop} />
}

const Frame = ({ children }: { children: ReactNode }) => <div className="h-[640px] w-[800px]">{children}</div>

export const ReactOrganizationOnly: Story = {
	render: () => (
		<Frame>
			<ReactDialog withUsers={false} />
		</Frame>
	),
}
export const PortOrganizationOnly: Story = {
	render: () => (
		<Frame>
			<PortDialog withUsers={false} />
		</Frame>
	),
}

export const ReactWithUsers: Story = {
	render: () => (
		<Frame>
			<ReactDialog withUsers />
		</Frame>
	),
}
export const PortWithUsers: Story = {
	render: () => (
		<Frame>
			<PortDialog withUsers />
		</Frame>
	),
}
