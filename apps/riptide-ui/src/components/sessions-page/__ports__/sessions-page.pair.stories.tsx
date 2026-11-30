import { Island } from '@humanlayer/ui/effect-ui/Island'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { useSidebarStore } from '@/hooks/stores/sidebarStore'
import { useTaskViewPreferencesStore } from '@/hooks/stores/taskViewPreferencesStore'

import { SessionsPage } from '../SessionsPage'
import type { SessionsRouteTab } from '../sessionsRoute'
import { SessionsPage as SessionsPagePort } from '../SessionsPage.ui'

const meta = {
	title: 'Ports/SessionsPage',
	parameters: { layout: 'fullscreen' },
	decorators: [
		(Story) => (
			<div className="flex h-[560px] w-[1040px] flex-col">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const task = (id: string, name: string, createdAt: bigint, patch: Record<string, unknown> = {}) => ({
	id,
	name,
	created_at: createdAt,
	updated_at: createdAt,
	archived: false,
	is_draft: false,
	team_id: null,
	project_id: null,
	organization_id: 'org-1',
	default_working_directory: null,
	resource_owner_user_id: 'user-1',
	...patch,
})

const session = (id: string, taskId: string, status: string, labelName: string | null, activity: bigint) => ({
	id,
	task_id: taskId,
	created_by: 'user-1',
	resource_owner_user_id: 'user-1',
	status,
	title: null,
	summary: null,
	prompt: null,
	model: null,
	archived: false,
	last_activity_at: activity,
	created_at: activity,
	labels: labelName === null ? null : [{ name: labelName, title: labelName }],
	next_step_suggestions: null,
	working_directory: null,
	permissions_mode: null,
})

const TASKS = [
	task('task-1', 'Ship the billing page', 1_767_348_000_000n),
	task('task-2', 'Fix the flaky sync test', 1_767_259_800_000n),
	task('task-3', 'Draft the release notes', 1_767_171_600_000n),
]

const SESSIONS = [
	session('session-1', 'task-1', 'running', 'rpi:implementation', 1_767_351_600_000n),
	session('session-2', 'task-1', 'done', 'rpi:plan', 1_767_348_100_000n),
	session('session-3', 'task-2', 'done', 'rpi:research', 1_767_262_800_000n),
	session('session-4', 'task-3', 'done', null, 1_767_174_600_000n),
]

function collectionOf<Row extends { id: string }>(rows: Row[]) {
	return createCollection<Row, string>({
		id: `sessions-page-${crypto.randomUUID()}`,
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

function useStaged(filled: boolean) {
	const [staged] = useState(() => {
		useTaskViewPreferencesStore.setState({ layout: 'list', mode: 'everything', selectedUserIds: [], grouped: false })
		useFocusStore.setState({ focusedSessionId: null, focusedTaskId: null, focusedTaskDraftId: null })
		useSidebarStore.setState({ sidebarCollapsed: false })
		return {
			sync: {
				tasksCollection: collectionOf(filled ? TASKS : []),
				sessionsCollection: collectionOf(filled ? SESSIONS : []),
				eventsCollection: collectionOf([]),
				queuedMessagesCollection: collectionOf([]),
				taskOrganizationAclsCollection: collectionOf([]),
				taskUserAclsCollection: collectionOf([]),
				approvalsCollection: collectionOf([]),
				artifactCommentsCollection: collectionOf([]),
				artifactsMetadataCollection: collectionOf([]),
				diffCommentsCollection: collectionOf([]),
				taskWorkspaceSetupForHostCollection: collectionOf([]),
			},
			internal: { confirmTx: {} },
		}
	})
	return staged
}

function Frame({ filled, children }: { filled: boolean; children: ReactNode }) {
	const { sync, internal } = useStaged(filled)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the page reads only the collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return (
		// SAFETY: as above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

const react = (tab: SessionsRouteTab, filled: boolean): Story => ({
	render: () => (
		<Frame filled={filled}>
			<SessionsPage tab={tab} routeTo="/sessions" />
		</Frame>
	),
})
const port = (tab: SessionsRouteTab, filled: boolean): Story => ({
	render: () => (
		<Frame filled={filled}>
			<Island component={SessionsPagePort} props={{ tab, routeTo: '/sessions' }} />
		</Frame>
	),
})

export const ReactTasks = react('tasks', true)
export const PortTasks = port('tasks', true)

export const ReactSessions = react('sessions', true)
export const PortSessions = port('sessions', true)

export const ReactDrafts = react('drafts', true)
export const PortDrafts = port('drafts', true)

export const ReactTasksEmpty = react('tasks', false)
export const PortTasksEmpty = port('tasks', false)
