import type { SidebarTask } from '@humanlayer/ui/components/sidebar/types'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { GitBranch } from 'lucide-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { useSidebarStore } from '@/hooks/stores/sidebarStore'

import { WiredTaskRow } from '../WiredTaskRow'
import { WiredTaskRowDemo } from './wired-task-row.pair.ui'

const meta = {
	title: 'Ports/WiredTaskRow',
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

const TASK: SidebarTask = {
	id: 'task-1',
	name: 'Billing rewrite',
	ownerUserId: 'user-1',
	status: 'running',
	createdAt: '2h',
	sessions: [
		{ id: 'session-1', name: 'Wire up billing', ownerUserId: 'user-1', status: 'running', createdAt: '2h' },
		{
			id: 'session-2',
			name: 'Reproduce the flaky sync test',
			ownerUserId: 'user-1',
			status: 'needs_approval',
			createdAt: '1h',
		},
	],
}
const EMPTY: SidebarTask = { ...TASK, id: 'task-2', name: 'Plan the roadmap', status: 'idle', sessions: [] }

interface Variant {
	readonly task: SidebarTask
	readonly projectTree?: boolean
	readonly expanded?: boolean
	readonly focused?: boolean
}

function collectionOf() {
	return createCollection<{ id: string }, string>({
		id: `wired-task-row-${crypto.randomUUID()}`,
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
		useFocusStore.setState({ focusedSidebarItem: variant.focused ? { type: 'task', id: variant.task.id } : null })
		useSidebarStore.setState({ expandedTaskIds: variant.expanded ? [variant.task.id] : [] })
		return {
			sync: {
				sessionsCollection: collectionOf(),
				tasksCollection: collectionOf(),
				eventsCollection: collectionOf(),
				queuedMessagesCollection: collectionOf(),
				taskOrganizationAclsCollection: collectionOf(),
				taskUserAclsCollection: collectionOf(),
				artifactsMetadataCollection: collectionOf(),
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
				<WiredTaskRow
					task={variant.task}
					projectTree={variant.projectTree}
					leadingIcon={
						variant.projectTree ? (
							<GitBranch aria-hidden className="size-3 shrink-0 text-muted-foreground" />
						) : undefined
					}
				/>
			</ul>
		</ReactFrame>
	),
})
const port = (variant: Variant): Story => ({
	render: () => (
		<PortFrame variant={variant}>
			<Island
				component={WiredTaskRowDemo}
				props={{ task: variant.task, projectTree: variant.projectTree ?? false, withIcon: variant.projectTree ?? false }}
				islandKey="wired-task-row-story"
			/>
		</PortFrame>
	),
})

const CLOSED: Variant = { task: TASK }
const EXPANDED: Variant = { task: TASK, expanded: true }
const NO_SESSIONS: Variant = { task: EMPTY }
const FOCUSED: Variant = { task: TASK, focused: true }
const PROJECT_TREE: Variant = { task: TASK, projectTree: true }
const PROJECT_TREE_EXPANDED: Variant = { task: TASK, projectTree: true, expanded: true }

export const ReactClosed = react(CLOSED)
export const PortClosed = port(CLOSED)

export const ReactExpanded = react(EXPANDED)
export const PortExpanded = port(EXPANDED)

export const ReactNoSessions = react(NO_SESSIONS)
export const PortNoSessions = port(NO_SESSIONS)

export const ReactFocused = react(FOCUSED)
export const PortFocused = port(FOCUSED)

export const ReactProjectTree = react(PROJECT_TREE)
export const PortProjectTree = port(PROJECT_TREE)

export const ReactProjectTreeExpanded = react(PROJECT_TREE_EXPANDED)
export const PortProjectTreeExpanded = port(PROJECT_TREE_EXPANDED)
