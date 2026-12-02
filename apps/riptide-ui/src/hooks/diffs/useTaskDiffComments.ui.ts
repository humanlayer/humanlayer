import type { DiffComment } from '@humanlayer/db/tables/diff-comments'
import { eq } from '@tanstack/db'
import type { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import type { OrgMember } from '@/hooks/useOrgMembers.ui'
import type { OrgMembersState } from '@/hooks/useOrgMembers.ui'

export type TaskDiffComment = DiffComment & {
	author: OrgMember | undefined
}

// `useTaskDiffComments(taskId)` as a live-query Stream plus the function that joins it with the org members. The Model holds
//   read: opaque<TaskDiffCommentsRead>() (initial `noLiveQueryRead()`), members: opaque<OrgMembersState>() (from `orgMembersStream()`).
//   Subscription.make('task-diff-comments', [taskId], ([taskId]) => taskDiffCommentsStream(taskId).pipe(Stream.map(toMessage)))
// `taskDiffComments(read, members)` in `view` or `update` is the hook's `{ rows, isLoading }`.
export const taskDiffCommentsStream = (taskId: string) =>
	syncLiveQueryStream((q, { diffCommentsCollection }) =>
		q.from({ comments: diffCommentsCollection }).where(({ comments }) => eq(comments.task_id, taskId)),
	)

export type TaskDiffCommentsRead = Stream.Success<ReturnType<typeof taskDiffCommentsStream>>

export const taskDiffComments = (
	read: Pick<TaskDiffCommentsRead, 'data' | 'isLoading'>,
	members: OrgMembersState,
): { rows: TaskDiffComment[]; isLoading: boolean } => ({
	// SAFETY: the live query selects whole rows of the diff comments collection.
	rows: ((read.data ?? []) as DiffComment[]).map((comment) => ({
		...comment,
		author: members.membersMap.get(comment.created_by_user_id),
	})),
	isLoading: read.isLoading || members.isLoading,
})
