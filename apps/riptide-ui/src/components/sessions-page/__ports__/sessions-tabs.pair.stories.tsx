import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { AuthBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useFocusStore } from '@/hooks/stores/focusStore'

import { ActiveSessionsTab } from '../ActiveSessionsTab'
import { DraftsTab } from '../DraftsTab'
import { ReactActiveSessionsTab } from './ReactActiveSessionsTab.reference'
import { ReactDraftsTab } from './ReactDraftsTab.reference'

const meta = {
	title: 'Ports/SessionsTabs',
	parameters: { layout: 'fullscreen' },
	decorators: [
		(Story) => (
			<div className="flex h-[520px] w-[1040px] flex-col overflow-y-auto">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const USER_ID = 'user-1'

const task = (id: string, name: string, createdAt: bigint, patch: Record<string, unknown> = {}) => ({
	id,
	name,
	slug: id,
	created_at: createdAt,
	updated_at: createdAt,
	archived: false,
	is_draft: false,
	team_id: null,
	project_id: null,
	organization_id: 'org-1',
	default_working_directory: null,
	ticket_id: null,
	ticket_description: null,
	ticket_provider: null,
	resource_owner_user_id: USER_ID,
	...patch,
})

const session = (
	id: string,
	taskId: string | null,
	status: string,
	title: string | null,
	labelName: string | null,
	activity: bigint,
) => ({
	id,
	task_id: taskId,
	created_by: USER_ID,
	resource_owner_user_id: USER_ID,
	status,
	title,
	summary: null,
	prompt: title,
	model: 'claude-opus-4',
	archived: false,
	last_activity_at: activity,
	created_at: activity,
	labels: labelName === null ? null : [{ name: labelName, title: labelName }],
	working_directory: '/Users/dev/app',
	permissions_mode: 'default',
})

const TASKS = [
	task('task-1', 'Ship the billing page', 1_767_348_000_000n),
	task('task-2', 'Fix the flaky sync test', 1_767_259_800_000n),
	task('draft-task-1', 'Plan the Q1 roadmap', 1_767_171_600_000n, { is_draft: true }),
	task('draft-task-2', '', 1_767_085_200_000n, { is_draft: true }),
]

const SESSIONS = [
	session('session-1', 'task-1', 'running', 'Wire up billing', 'rpi:implementation', 1_767_351_600_000n),
	session('session-2', 'task-1', 'ready_for_input', 'Plan the billing page', 'rpi:plan', 1_767_348_100_000n),
	session('session-3', 'task-2', 'needs_approval', 'Reproduce the flake', 'rpi:research', 1_767_262_800_000n),
	session('session-4', null, 'ready_for_input', 'Scratch session', null, 1_767_174_600_000n),
	session('draft-session-1', 'task-1', 'draft', 'Follow up on invoices', null, 1_767_090_000_000n),
	session('draft-session-2', null, 'draft', null, null, 1_767_080_000_000n),
]

function collectionOf<Row extends { id: string }>(rows: Row[]) {
	return createCollection<Row, string>({
		id: `sessions-tabs-${crypto.randomUUID()}`,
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
		useFocusStore.setState({ focusedSessionId: null, focusedTaskDraftId: null, focusSource: 'keyboard' })
		return {
			sync: {
				tasksCollection: collectionOf(filled ? TASKS : []),
				sessionsCollection: collectionOf(filled ? SESSIONS : []),
				eventsCollection: collectionOf([]),
				queuedMessagesCollection: collectionOf([]),
			},
			internal: { confirmTx: {} },
		}
	})
	return staged
}

function Frame({ filled, children }: { filled: boolean; children: ReactNode }) {
	const { sync, internal } = useStaged(filled)
	const auth = useAuth()
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	// SAFETY: a story: the tabs read only the signed-in user's id.
	stageBridge(AuthBridge, { ...auth, user: { id: USER_ID } as never })
	// SAFETY: a story: the tabs read only the collections staged above.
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

const activeReact = (filled: boolean): Story => ({
	render: () => (
		<Frame filled={filled}>
			<ReactActiveSessionsTab userId={USER_ID} />
		</Frame>
	),
})
// The adapter: the Island over the port.
const activePort = (filled: boolean): Story => ({
	render: () => (
		<Frame filled={filled}>
			<ActiveSessionsTab />
		</Frame>
	),
})

const draftsReact = (filled: boolean): Story => ({
	render: () => (
		<Frame filled={filled}>
			<ReactDraftsTab userId={USER_ID} />
		</Frame>
	),
})
const draftsPort = (filled: boolean): Story => ({
	render: () => (
		<Frame filled={filled}>
			<DraftsTab />
		</Frame>
	),
})

export const ReactActive = activeReact(true)
export const PortActive = activePort(true)

export const ReactActiveEmpty = activeReact(false)
export const PortActiveEmpty = activePort(false)

export const ReactDrafts = draftsReact(true)
export const PortDrafts = draftsPort(true)

export const ReactDraftsEmpty = draftsReact(false)
export const PortDraftsEmpty = draftsPort(false)
