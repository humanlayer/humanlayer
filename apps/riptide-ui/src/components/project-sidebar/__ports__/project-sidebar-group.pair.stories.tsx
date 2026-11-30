import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { createProjectSidebarStore } from '@/hooks/stores/projectSidebarStore'
import { useSidebarStore } from '@/hooks/stores/sidebarStore'

import type { ProjectSidebarGroup as Group, ProjectSidebarTask, SidebarProject } from '../derive-project-sidebar'
import { ProjectSidebarGroup } from '../ProjectSidebarGroup'
import { ProjectSidebarGroupDemo } from './project-sidebar-group.pair.ui'

const meta = {
	title: 'Ports/ProjectSidebarGroup',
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

const noop = () => {}

const task = (id: string, name: string, status: ProjectSidebarTask['status']): ProjectSidebarTask => ({
	id,
	name,
	ownerUserId: 'user-1',
	status,
	createdAt: '2h',
	sessions: [{ id: `${id}-session`, name: `${name} session`, ownerUserId: 'user-1', status, createdAt: '2h' }],
	allSessionIds: [`${id}-session`],
	unresolvedProject: false,
})

const project = (id: string, name: string, archived: boolean): SidebarProject =>
	// SAFETY: a story: the group reads only the id, the name and the archived flag.
	({ id, name, archived }) as unknown as SidebarProject

const GROUPS = {
	humanlayer: {
		id: 'p-1',
		name: 'HumanLayer',
		project: project('p-1', 'HumanLayer', false),
		tasks: [task('task-1', 'Billing rewrite', 'running'), task('task-2', 'Plan the roadmap', 'idle')],
	},
	empty: { id: 'p-2', name: 'Docs', project: project('p-2', 'Docs', false), tasks: [] },
	archived: { id: 'p-3', name: 'Legacy', project: project('p-3', 'Legacy', true), tasks: [] },
	other: { id: 'other', name: 'Other', tasks: [task('task-3', 'Loose task', 'idle')] },
} satisfies Record<string, Group>

const PROJECT_IDS = ['p-1', 'p-2', 'p-3']

interface Variant {
	readonly group: Group
	readonly open: boolean
}

function collectionOf() {
	return createCollection<{ id: string }, string>({
		id: `project-sidebar-group-${crypto.randomUUID()}`,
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

function useStaged() {
	const [staged] = useState(() => {
		useFocusStore.setState({ focusedSidebarItem: null })
		useSidebarStore.setState({ expandedTaskIds: [] })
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
			store: createProjectSidebarStore('user-1', 'org-1'),
		}
	})
	return staged
}

function ReactFrame({ children }: { children: (store: ReturnType<typeof createProjectSidebarStore>) => ReactNode }) {
	const { sync, internal, store } = useStaged()
	return (
		// SAFETY: a story: the rows read only the collections staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>{children(store)}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortFrame({ children }: { children: (store: ReturnType<typeof createProjectSidebarStore>) => ReactNode }) {
	const { sync, internal, store } = useStaged()
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the rows read only the collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return children(store)
}

const react = (variant: Variant): Story => ({
	render: () => (
		<ReactFrame>
			{(store) => (
				<ProjectSidebarGroup
					group={variant.group}
					store={store}
					open={variant.open}
					onToggle={noop}
					projectIds={PROJECT_IDS}
				/>
			)}
		</ReactFrame>
	),
})
const port = (variant: Variant): Story => ({
	render: () => (
		<PortFrame>
			{(store) => (
				<Island
					component={ProjectSidebarGroupDemo}
					props={{ group: variant.group, store, open: variant.open, projectIds: PROJECT_IDS }}
					islandKey="project-sidebar-group-story"
				/>
			)}
		</PortFrame>
	),
})

const OPEN: Variant = { group: GROUPS.humanlayer, open: true }
const CLOSED: Variant = { group: GROUPS.humanlayer, open: false }
const EMPTY: Variant = { group: GROUPS.empty, open: true }
const ARCHIVED: Variant = { group: GROUPS.archived, open: true }
const OTHER: Variant = { group: GROUPS.other, open: true }

export const ReactOpen = react(OPEN)
export const PortOpen = port(OPEN)
export const ReactClosed = react(CLOSED)
export const PortClosed = port(CLOSED)
export const ReactEmpty = react(EMPTY)
export const PortEmpty = port(EMPTY)
export const ReactArchived = react(ARCHIVED)
export const PortArchived = port(ARCHIVED)
export const ReactOther = react(OTHER)
export const PortOther = port(OTHER)
