import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { useTaskViewPreferencesStore } from '@/hooks/stores/taskViewPreferencesStore'

import { WiredListTasksView } from '../WiredListTasksView'
import { ReactWiredListTasksView } from './ReactWiredListTasksView.reference'

const meta = {
	title: 'Ports/WiredListTasksView',
	parameters: { layout: 'fullscreen' },
	decorators: [
		(Story) => (
			<div className="flex h-[520px] w-[1040px] flex-col">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const task = (id: string, name: string, createdAt: bigint) => ({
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
})

const session = (
	id: string,
	taskId: string,
	status: string,
	labelName: string | null,
	activity: bigint,
	patch: Record<string, unknown> = {},
) => ({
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
	...patch,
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

const ACLS = [{ id: 'acl-1', task_id: 'task-2', permission_level: 'read' }]

function collectionOf<Row extends { id: string }>(rows: Row[]) {
	return createCollection<Row, string>({
		id: `wired-list-tasks-view-${crypto.randomUUID()}`,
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

function useStaged(hasTasks: boolean, grouped: boolean) {
	const [staged] = useState(() => {
		useTaskViewPreferencesStore.setState({ layout: 'list', mode: 'everything', selectedUserIds: [], grouped })
		useFocusStore.setState({ focusedTaskId: hasTasks ? 'task-2' : null, focusSource: 'keyboard' })
		return {
			sync: {
				tasksCollection: collectionOf(hasTasks ? TASKS : []),
				sessionsCollection: collectionOf(hasTasks ? SESSIONS : []),
				taskOrganizationAclsCollection: collectionOf(hasTasks ? ACLS : []),
				taskUserAclsCollection: collectionOf([]),
			},
			internal: { confirmTx: {} },
		}
	})
	return staged
}

function ReactFrame({ hasTasks, grouped, children }: { hasTasks: boolean; grouped: boolean; children: ReactNode }) {
	const { sync, internal } = useStaged(hasTasks, grouped)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's. The table inside is an island, so it reads the bridge.
	useAuth()
	// SAFETY: a story: the view reads only the collections staged above.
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

function PortFrame({ hasTasks, grouped, children }: { hasTasks: boolean; grouped: boolean; children: ReactNode }) {
	const { sync, internal } = useStaged(hasTasks, grouped)
	useAuth()
	// SAFETY: a story: the view reads only the collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return children
}

const react = (hasTasks: boolean, grouped: boolean): Story => ({
	render: () => (
		<ReactFrame hasTasks={hasTasks} grouped={grouped}>
			<ReactWiredListTasksView />
		</ReactFrame>
	),
})
const port = (hasTasks: boolean, grouped: boolean): Story => ({
	render: () => (
		<PortFrame hasTasks={hasTasks} grouped={grouped}>
			<WiredListTasksView />
		</PortFrame>
	),
})

export const ReactFlat = react(true, false)
export const PortFlat = port(true, false)

export const ReactGrouped = react(true, true)
export const PortGrouped = port(true, true)

export const ReactEmpty = react(false, false)
export const PortEmpty = port(false, false)
