import type { KanbanColumns } from '@humanlayer/ui/components/kanban'
import type { SessionLabel } from '@humanlayer/ui/components/session-label-badge.ui'
import type { UserOption } from '@humanlayer/ui/components/user-multi-select.ui'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { getInitials } from '@humanlayer/ui/lib/comment-utils'
import { and, eq, inArray } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { useUnreadStore } from '@/hooks/stores/unreadStore'
import { buildKanbanColumns, type KanbanSessionInput, type KanbanTaskInput } from '@/lib/kanban/columnEngine'
import { isTaskEligibleForBoard, matchesTaskScope, type TaskScope } from '@/lib/tasks/taskScope'

import { orgMembersStream } from './useOrgMembers.ui'

export type UseKanbanColumnsResult = {
	readonly columns: KanbanColumns
	readonly userOptions: UserOption[]
	readonly totalCards: number
	readonly totalTaskCount: number
	readonly isReady: boolean
	readonly ownerByTaskId: Map<string, string | null>
	readonly sessionIdsByTaskId: Map<string, string[]>
}

const taskRowsStream = (mode: TaskScope['mode'], selectedUserIds: ReadonlyArray<string>) =>
	syncLiveQueryStream((q, { tasksCollection }) =>
		q
			.from({ tasks: tasksCollection })
			.where(({ tasks }) => {
				const visibleTask = and(eq(tasks.archived, false), eq(tasks.is_draft, false))

				if (mode === 'mine') {
					return visibleTask
				}

				if (selectedUserIds.length > 0) {
					return and(visibleTask, inArray(tasks.resource_owner_user_id, [...selectedUserIds]))
				}

				return visibleTask
			})
			.select(({ tasks }) => ({
				id: tasks.id,
				name: tasks.name,
				created_at: tasks.created_at,
				archived: tasks.archived,
				is_draft: tasks.is_draft,
				resource_owner_user_id: tasks.resource_owner_user_id,
			})),
	)

const sessionRowsStream = (visibleTaskIds: string[]) =>
	syncLiveQueryStream((q, { sessionsCollection }) => {
		if (visibleTaskIds.length === 0) {
			return undefined
		}

		return q
			.from({ sessions: sessionsCollection })
			.where(({ sessions }) => inArray(sessions.task_id, visibleTaskIds))
			.select(({ sessions }) => ({
				id: sessions.id,
				task_id: sessions.task_id,
				created_by: sessions.created_by,
				resource_owner_user_id: sessions.resource_owner_user_id,
				labels: sessions.labels,
				archived: sessions.archived,
				last_activity_at: sessions.last_activity_at,
				status: sessions.status,
			}))
	})

const ownerRowsStream = () =>
	syncLiveQueryStream((q, { tasksCollection }) =>
		q
			.from({ tasks: tasksCollection })
			.where(({ tasks }) => and(eq(tasks.archived, false), eq(tasks.is_draft, false)))
			.select(({ tasks }) => ({
				resource_owner_user_id: tasks.resource_owner_user_id,
			})),
	)

type TaskReads = Stream.Success<ReturnType<typeof taskRowsStream>>
type SessionReads = Stream.Success<ReturnType<typeof sessionRowsStream>>
type OwnerReads = Stream.Success<ReturnType<typeof ownerRowsStream>>
type SessionRow = NonNullable<SessionReads['data']>[number]
type Members = Stream.Success<ReturnType<typeof orgMembersStream>>['membersMap']

const displayNameOf = (member: { firstName?: string | null; lastName?: string | null; email: string }) =>
	[member.firstName, member.lastName].filter(Boolean).join(' ') || member.email

const sessionsByTask = (sessions: SessionReads['data']) => {
	const map = new Map<string, SessionRow[]>()
	for (const session of sessions ?? []) {
		if (!session.task_id) {
			continue
		}
		const taskSessions = map.get(session.task_id) ?? []
		taskSessions.push(session)
		map.set(session.task_id, taskSessions)
	}

	for (const taskSessions of map.values()) {
		taskSessions.sort((a, b) => {
			const aActivity = a.last_activity_at ?? 0n
			const bActivity = b.last_activity_at ?? 0n
			return aActivity === bActivity ? 0 : aActivity > bActivity ? -1 : 1
		})
	}

	return map
}

// The hook's memos and its `isReady`, over the four reads and the unread set.
const deriveKanban = (input: {
	readonly scope: TaskScope
	readonly tasks: TaskReads
	readonly sessions: SessionReads
	readonly owners: OwnerReads
	readonly membersMap: Members
	readonly unreadSessionIds: Set<string>
}): UseKanbanColumnsResult => {
	const { scope, tasks, sessions, owners, membersMap, unreadSessionIds } = input
	const taskRows = tasks.data ?? []
	const ownerRows = owners.data
	const sessionsByTaskId = sessionsByTask(sessions.data)

	const visibleTaskRows = taskRows.filter((task) => {
		if (!isTaskEligibleForBoard(task, scope)) {
			return false
		}
		return matchesTaskScope(
			task,
			(sessionsByTaskId.get(task.id) ?? []).map((session) => session.created_by),
			scope,
		)
	})

	const kanbanTasks: KanbanTaskInput[] = visibleTaskRows.map((task) => ({
		id: task.id,
		name: task.name,
		created_at: task.created_at,
		is_draft: task.is_draft ?? false,
		resource_owner_user_id: task.resource_owner_user_id,
		sessions: (sessionsByTaskId.get(task.id) ?? []).map(
			(s): KanbanSessionInput => ({
				id: s.id,
				archived: s.archived ?? false,
				labels: (s.labels as SessionLabel[] | null) ?? null,
				last_activity_at: s.last_activity_at,
				resource_owner_user_id: s.resource_owner_user_id,
				status: s.status,
			}),
		),
	}))

	const columns: KanbanColumns = buildKanbanColumns({
		tasks: kanbanTasks,
		unreadSessionIds,
		resolveOwner: (ownerId) => {
			const member = ownerId ? membersMap.get(ownerId) : undefined
			const displayName = member ? displayNameOf(member) : undefined
			return {
				initials: getInitials(displayName),
				avatarUrl: member?.profilePictureUrl,
			}
		},
	})

	const totalCards = columns.reduce((sum, column) => sum + column.cards.length, 0)

	// Total non-archived, non-draft tasks regardless of the Mine/Everything filter: zero means first-run, not a filter.
	const totalTaskCount = ownerRows?.length ?? 0

	// Org members that own at least one active task, plus the selected ones so the selection stays togglable.
	const ownerIds = new Set<string>()
	for (const task of ownerRows ?? []) {
		if (task.resource_owner_user_id) {
			ownerIds.add(task.resource_owner_user_id)
		}
	}
	const options: UserOption[] = []
	for (const member of membersMap.values()) {
		const displayName = displayNameOf(member)
		options.push({
			id: member.id,
			name: displayName,
			avatarUrl: member.profilePictureUrl,
			initials: getInitials(displayName),
		})
	}
	const userOptions = options
		.filter((option) => ownerIds.has(option.id) || scope.selectedUserIds.includes(option.id))
		.sort((a, b) => a.name.localeCompare(b.name))

	const ownerByTaskId = new Map<string, string | null>()
	for (const task of taskRows) {
		ownerByTaskId.set(task.id, task.resource_owner_user_id ?? null)
	}

	// Non-archived session ids per task, for the archive action to cascade without re-querying every session.
	const sessionIdsByTaskId = new Map<string, string[]>()
	for (const task of taskRows) {
		sessionIdsByTaskId.set(
			task.id,
			(sessionsByTaskId.get(task.id) ?? []).filter((session) => !session.archived).map((session) => session.id),
		)
	}

	const sessionsReady = taskRows.length === 0 || sessions.isReady
	const isReady = tasks.isReady && sessionsReady && owners.isReady

	return { columns, userOptions, totalCards, totalTaskCount, isReady, ownerByTaskId, sessionIdsByTaskId }
}

// `useKanbanColumns(scope)` as a Stream of its result (schema: `opaque<UseKanbanColumnsResult>()`). The task query
// closes over the scope's mode and owners, so key the Subscription on primitives and rebuild the scope inside:
//   Subscription.make('kanban', [mode, selectedKey, currentUserId], ([mode, selectedKey, currentUserId]) =>
//     kanbanColumnsStream({ mode, selectedUserIds: selectedKey === '' ? [] : selectedKey.split(','), currentUserId })
//       .pipe(Stream.map((result) => Message.ChangedKanban({ result }))))
// The scope's other fields are read when a task is placed, as in the hook. Drafts and archived tasks stay out of the
// board and unresolved comments are not joined here, as in the hook.
export const kanbanColumnsStream = (scope: TaskScope): Stream.Stream<UseKanbanColumnsResult> => {
	const tasks = taskRowsStream(scope.mode, scope.selectedUserIds)
	const sessions = tasks.pipe(
		Stream.map((read) => (read.data ?? []).map((task) => task.id)),
		Stream.changesWith((left, right) => left.join('\0') === right.join('\0')),
		Stream.switchMap((visibleTaskIds) => sessionRowsStream(visibleTaskIds)),
	)
	return Stream.zipLatestAll(
		tasks,
		sessions,
		ownerRowsStream(),
		orgMembersStream(),
		zustandStream(useUnreadStore, (state) => state.unreadSessionIds),
	).pipe(
		Stream.map(([taskReads, sessionReads, ownerReads, members, unreadSessionIds]) =>
			deriveKanban({
				scope,
				tasks: taskReads,
				sessions: sessionReads,
				owners: ownerReads,
				membersMap: members.membersMap,
				unreadSessionIds,
			}),
		),
	)
}
