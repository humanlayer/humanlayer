import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { SidebarSession } from '@humanlayer/ui/components/sidebar/types'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useFocusStore } from '@/hooks/stores/focusStore'

import { WiredSessionRow as WiredSessionRowUi } from '../WiredSessionRow.ui'
import { ReactWiredSessionRow } from './ReactWiredSessionRow.reference'

const meta = {
	title: 'Ports/WiredSessionRow',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="w-[280px] border border-border/60 bg-background">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const SESSION: SidebarSession = {
	id: 'session-1',
	name: 'Wire up billing',
	ownerUserId: 'user-1',
	status: 'running',
	createdAt: '2h',
}
const APPROVAL: SidebarSession = { ...SESSION, id: 'session-2', name: 'Reproduce the flaky sync test', status: 'needs_approval' }
const UNREAD: SidebarSession = { ...SESSION, id: 'session-3', name: 'Plan the roadmap', status: undefined, isUnread: true }

interface Variant {
	readonly session: SidebarSession
	readonly taskId?: string
	readonly projectTree?: boolean
	readonly focused?: boolean
}

function collectionOf() {
	return createCollection<{ id: string }, string>({
		id: `wired-session-row-${crypto.randomUUID()}`,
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

function useStaged(variant: Variant) {
	const [staged] = useState(() => {
		useFocusStore.setState({
			focusedSidebarItem: variant.focused
				? variant.taskId
					? { type: 'session', id: variant.session.id, taskId: variant.taskId }
					: { type: 'standalone-session', id: variant.session.id }
				: null,
		})
		return {
			sync: {
				sessionsCollection: collectionOf(),
				tasksCollection: collectionOf(),
				eventsCollection: collectionOf(),
				queuedMessagesCollection: collectionOf(),
			},
			internal: { confirmTx: {} },
		}
	})
	return staged
}

function ReactFrame({ variant, children }: { variant: Variant; children: ReactNode }) {
	const { sync, internal } = useStaged(variant)
	return (
		// SAFETY: a story: the row reads only the collections staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortFrame({ variant, children }: { variant: Variant; children: ReactNode }) {
	const { sync, internal } = useStaged(variant)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the row reads only the collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return children
}

const react = (variant: Variant): Story => ({
	render: () => (
		<ReactFrame variant={variant}>
			<ul className="flex flex-col">
				<ReactWiredSessionRow session={variant.session} taskId={variant.taskId} projectTree={variant.projectTree} />
			</ul>
		</ReactFrame>
	),
})
const port = (variant: Variant): Story => ({
	render: () => (
		<PortFrame variant={variant}>
			<ul className="flex flex-col">
				<Island
					component={WiredSessionRowUi}
					props={{ session: variant.session, taskId: variant.taskId, projectTree: variant.projectTree }}
					islandKey="wired-session-row-story"
				/>
			</ul>
		</PortFrame>
	),
})

const RUNNING: Variant = { session: SESSION }
const NESTED: Variant = { session: SESSION, taskId: 'task-1' }
const PROJECT_TREE: Variant = { session: APPROVAL, projectTree: true }
const NESTED_PROJECT_TREE: Variant = { session: UNREAD, taskId: 'task-1', projectTree: true }
const FOCUSED: Variant = { session: SESSION, focused: true }
const FOCUSED_NESTED: Variant = { session: APPROVAL, taskId: 'task-1', focused: true }

export const ReactRunning = react(RUNNING)
export const PortRunning = port(RUNNING)

export const ReactNested = react(NESTED)
export const PortNested = port(NESTED)

export const ReactProjectTree = react(PROJECT_TREE)
export const PortProjectTree = port(PROJECT_TREE)

export const ReactNestedProjectTree = react(NESTED_PROJECT_TREE)
export const PortNestedProjectTree = port(NESTED_PROJECT_TREE)

export const ReactFocused = react(FOCUSED)
export const PortFocused = port(FOCUSED)

export const ReactFocusedNested = react(FOCUSED_NESTED)
export const PortFocusedNested = port(FOCUSED_NESTED)
