import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { type ExistingTaskDraft } from '@/components/NewTaskFormV2'
import { NewTaskFormV2Wired as NewTaskFormV2WiredPort } from '@/components/NewTaskFormV2.ui'
import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'

import { ReactNewTaskFormV2Wired } from './ReactNewTaskFormV2Wired.reference'

const meta = {
	title: 'Ports/NewTaskFormV2Wired',
	parameters: { layout: 'fullscreen' },
	decorators: [
		(Story) => (
			<div className="h-screen w-[1100px]">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const collectionOf = <Row extends { readonly id: string }>() =>
	createCollection<Row, string>({
		id: `new-task-form-${crypto.randomUUID()}`,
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

const confirmTx = async () => {}

// The collections the form reads, empty, and the confirmations it hands to the task actions.
function useStaged() {
	const [staged] = useState(() => ({
		sync: {
			tasksCollection: collectionOf(),
			sessionsCollection: collectionOf(),
			eventsCollection: collectionOf(),
			taskOrganizationAclsCollection: collectionOf(),
			onlineHostsCollection: collectionOf(),
		},
		syncInternal: { confirmTx: { tasks: confirmTx, sessions: confirmTx } },
	}))
	return staged
}

function ReactFrame({ children }: { children: ReactNode }) {
	const { sync, syncInternal } = useStaged()
	// SAFETY: a story: the form reads only the collections and confirmations staged above.
	return (
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={syncInternal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortFrame({ children }: { children: ReactNode }) {
	const { sync, syncInternal } = useStaged()
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the form reads only the collections and confirmations staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: a story: the form reads only the confirmations staged above.
	stageBridge(SyncInternalBridge, syncInternal as never)
	return <>{children}</>
}

const DRAFT: ExistingTaskDraft = {
	id: 'draft-1',
	name: 'Fix the flaky login test',
	slug: 'fix-the-flaky-login-test',
	default_working_directory: '/Users/dev/code/web',
	ticket_id: null,
	ticket_description: 'The login test fails one run in ten when the session cookie is slow to arrive.',
	ticket_provider: null,
	github_connection_id: null,
	ticket_repository_id: null,
	ticket_repository_full_name: null,
	is_draft: true,
}

function ReactForm(props: { initialName?: string; initialSlug?: string; draftId?: string; existingDraft?: ExistingTaskDraft }) {
	return (
		<ReactFrame>
			<ReactNewTaskFormV2Wired {...props} />
		</ReactFrame>
	)
}

function PortForm(props: { initialName?: string; initialSlug?: string; draftId?: string; existingDraft?: ExistingTaskDraft }) {
	return (
		<PortFrame>
			<Island component={NewTaskFormV2WiredPort} props={props} islandKey="story-new-task-form" />
		</PortFrame>
	)
}

export const ReactEmpty: Story = { render: () => <ReactForm /> }
export const PortEmpty: Story = { render: () => <PortForm /> }
export const ReactNamed: Story = { render: () => <ReactForm initialName="Add a billing page" /> }
export const PortNamed: Story = { render: () => <PortForm initialName="Add a billing page" /> }
export const ReactDraft: Story = { render: () => <ReactForm draftId={DRAFT.id} existingDraft={DRAFT} /> }
export const PortDraft: Story = { render: () => <PortForm draftId={DRAFT.id} existingDraft={DRAFT} /> }
