import type { Task } from '@humanlayer/db/tables/tasks'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { DiffReviewComparison } from '@humanlayer/ui/lib/diff-review/build-code-view-items'
import type { ProjectableDiffFile } from '@humanlayer/ui/lib/diff-review/project-diff-comments'
import { Effect } from 'effect'

import { createDiffCommentActions } from '@/actions/diff-comments'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { readApi } from '@/effect-ui/query.ui'
import type { TaskDiffComment } from '@/hooks/diffs/useTaskDiffComments'

import {
	addDiffComment,
	type DiffThread,
	type DiffWriteOutcome,
	type LineTarget,
	openDiffThreads,
	removeDiffComment,
	resolveDiffComments,
} from './diff-comments'

// The hooks of `diff-comments.ts`, as a Stream's reads and Commands. The pure helpers (`threadOf`, `lineThreads`,
// `fileThreads`, `threadPlace`, `authorPerson`, `diffCommentsMessage`, `parseDiffCommentMessage`) stay in `./diff-comments`.

// `useDiffThreads(taskId, files, comparisons)`: join `taskDiffCommentsStream(taskId)` with `orgMembersStream()` (see
// `useTaskDiffComments.ui.ts`), then pass its `{ rows, isLoading }` here. Read it in `view` or `update`.
export const diffThreadsOf = (
	comments: { rows: readonly TaskDiffComment[]; isLoading: boolean },
	files: readonly ProjectableDiffFile[],
	comparisons: readonly DiffReviewComparison[],
): { threads: DiffThread[]; loading: boolean } => ({
	threads: openDiffThreads(comments.rows, files, comparisons),
	loading: comments.isLoading,
})

// What the writes need from `useUserInfo()` (`userInfoStream()`).
export type DiffWriteIdentity = { dbOrganizationId: string | undefined; userId: string | undefined }

// The hook's actions over the synced diff comments collection; a write needs the sync context, as `useSync` did.
const writes = () => {
	const sync = readBridge(SyncBridge)
	const syncInternal = readBridge(SyncInternalBridge)
	if (sync === null || syncInternal === null) {
		throw new Error('useSync must be used within a SyncProvider')
	}
	return createDiffCommentActions(
		// SAFETY: Electric and query collections expose the same mutation surface.
		sync.diffCommentsCollection as Parameters<typeof createDiffCommentActions>[0],
		{ diffComments: readApi().client.diffComments },
		syncInternal.confirmTx.diffComments,
	)
}

// `useDiffCommentWrites(task)`: each is a Command body that never fails. When `outcome.toast` is set, show it
// (`UiStateMessage.ShowedToast({ text })`); `outcome.saved` is what the hook's `add` resolved to.

// `add(target, text)`.
export const saveDiffComment = (
	task: Pick<Task, 'id' | 'resource_owner_user_id'>,
	identity: DiffWriteIdentity,
	target: LineTarget,
	text: string,
): Effect.Effect<DiffWriteOutcome> => Effect.promise(() => addDiffComment(writes(), task, identity, target, text))

// `remove(commentId)`.
export const deleteDiffComment = (commentId: string): Effect.Effect<DiffWriteOutcome> =>
	Effect.promise(() => removeDiffComment(writes(), commentId))

// `resolve(rootCommentIds)`.
export const resolveDiffThreads = (
	task: Pick<Task, 'id'>,
	identity: Pick<DiffWriteIdentity, 'userId'>,
	rootCommentIds: readonly string[],
): Effect.Effect<DiffWriteOutcome> =>
	Effect.promise(() => resolveDiffComments(writes(), task, identity.userId, rootCommentIds))
