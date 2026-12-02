import type { Task } from '@humanlayer/db/tables/tasks'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { type DiffReviewComparison, getComparisonDiff } from '@humanlayer/ui/lib/diff-review/build-code-view-items'
import { buildDiffCommentSelectedDiff } from '@humanlayer/ui/lib/diff-review/diff-comment-excerpt'
import { exportDiffComments } from '@humanlayer/ui/lib/diff-review/export-diff-comments'
import {
	type ProjectableDiffComment,
	type ProjectableDiffFile,
	type ProjectedDiffThread,
	projectDiffComments,
} from '@humanlayer/ui/lib/diff-review/project-diff-comments'
import { Effect } from 'effect'
import { uuidv7 } from 'uuidv7'

import { createDiffCommentActions } from '@/actions/diff-comments'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { readApi } from '@/effect-ui/query.ui'
import type { TaskDiffComment } from '@/hooks/diffs/useTaskDiffComments.ui'
import { basename } from '@/minimalist/lib/format'
import type { CommentPerson } from '@/minimalist/lib/people'

// Diff comments for the ported review panel: the pure helpers (`threadOf`, `lineThreads`, `fileThreads`, `threadPlace`,
// `authorPerson`, `diffCommentsMessage`, `parseDiffCommentMessage`), then the reads and writes as a Stream's input and Commands.

export type DiffThread = ProjectedDiffThread

/** Where a new comment goes: one line of one file, in the comparison on screen. */
export type LineTarget = {
	file: { repoId: string; path: string; versionId?: string }
	comparison: DiffReviewComparison
	side: 'old' | 'new'
	line: number
}

/** The open threads of a task's comments, placed on the diff as it is now. */
export function openDiffThreads(
	comments: readonly ProjectableDiffComment[],
	files: readonly ProjectableDiffFile[],
	comparisons: readonly DiffReviewComparison[],
): DiffThread[] {
	return projectDiffComments({ comments, files, comparisons }).threads.filter(
		(thread) => !thread.root.is_resolved && !thread.root.is_deleted,
	)
}

/** The thread a comment belongs to, by the root's ID or a reply's, as links name either. */
export function threadOf(threads: readonly DiffThread[], commentId: string): DiffThread | undefined {
	return threads.find(
		(thread) => thread.root.id === commentId || thread.replies.some((reply) => reply.id === commentId),
	)
}

/** The diff file a thread sits in, when it sits in one the diff still shows. */
export function threadFileId(thread: DiffThread): string | undefined {
	return 'fileId' in thread.placement ? thread.placement.fileId : undefined
}

/** Threads on a line of a file, current or from an earlier version of it that still has the line, with that line. */
export function lineThreads(threads: readonly DiffThread[], fileId: string) {
	const placed: Array<{ thread: DiffThread; side: 'old' | 'new'; line: number }> = []
	for (const thread of threads) {
		const placement = thread.placement
		if (placement.status !== 'current' && placement.status !== 'outdated-inline') continue
		if (placement.fileId === fileId) placed.push({ thread, side: placement.side, line: placement.line })
	}
	return placed
}

/** Threads on a file whose line is gone or not loaded yet; they show above the file's diff. */
export function fileThreads(threads: readonly DiffThread[], fileId: string) {
	return threads.filter(
		(thread) =>
			(thread.placement.status === 'outdated-file' || thread.placement.status === 'pending') &&
			thread.placement.fileId === fileId,
	)
}

/** Where a thread sits when it isn't on a line of the current diff. Null when it is. */
export function threadPlace(thread: DiffThread): string | null {
	const line = thread.root.anchor_json?.start.line
	const at = line ? `Line ${line}` : null
	switch (thread.placement.status) {
		case 'current':
			return null
		case 'outdated-inline':
			return 'Outdated'
		case 'outdated-file':
			return at ? `${at} · outdated` : 'Outdated'
		case 'pending':
			return at
		case 'file-missing':
			return line ? `${thread.placement.path}:${line}` : thread.placement.path
	}
}

/** A diff comment's author with their picture, for its byline. */
export function authorPerson(comment: ProjectableDiffComment): CommentPerson {
	const name =
		[comment.author?.firstName, comment.author?.lastName].filter(Boolean).join(' ') ||
		comment.author?.email ||
		'A teammate'
	return { name, src: comment.author?.profilePictureUrl, agent: comment.created_by_agent }
}

type DiffCommentActions = ReturnType<typeof createDiffCommentActions>

/** What a write did: whether it saved, and the toast to show when it did not. */
export type DiffWriteOutcome = { saved: boolean; toast: string | null }

const written: DiffWriteOutcome = { saved: true, toast: null }

const failed = (toast: string): DiffWriteOutcome => ({ saved: false, toast })

/** Saves one line comment. Optimistic; the outcome says whether it persisted. */
export async function addDiffComment(
	actions: DiffCommentActions,
	task: Pick<Task, 'id' | 'resource_owner_user_id'>,
	identity: { dbOrganizationId: string | undefined; userId: string | undefined },
	target: LineTarget,
	text: string,
): Promise<DiffWriteOutcome> {
	const { dbOrganizationId, userId } = identity
	if (!dbOrganizationId || !userId || !target.file.versionId) {
		return failed('Could not add the comment. The diff for this file is still loading.')
	}
	const point = { side: target.side, line: target.line }
	const diff = getComparisonDiff(target.comparison)
	try {
		await actions.create({
			id: uuidv7(),
			taskId: task.id,
			contentText: text,
			anchor: {
				v: 1,
				repoId: target.file.repoId,
				path: target.file.path,
				// The anchor's names predate whole file versions: patchHash is the right side's version.
				patchHash: target.file.versionId,
				sourceVersionId: target.comparison.sourceVersionId,
				// The line as you saw it, for the agent; the file may change before it reads the comment.
				selectedDiff: diff ? buildDiffCommentSelectedDiff(diff, { start: point, end: point }) : undefined,
				start: point,
				end: point,
			},
			organizationId: dbOrganizationId,
			createdByUserId: userId,
			resourceOwnerUserId: task.resource_owner_user_id,
		}).isPersisted.promise
		return written
	} catch {
		return failed('Could not add the comment. Your text is kept; open the line again to retry.')
	}
}

export async function removeDiffComment(actions: DiffCommentActions, commentId: string): Promise<DiffWriteOutcome> {
	try {
		await actions.remove({ commentId }).isPersisted.promise
		return written
	} catch {
		return failed('Could not delete the comment. Try again.')
	}
}

// The server records who resolved it; the user ID only fills in the optimistic row.
export async function resolveDiffComments(
	actions: DiffCommentActions,
	task: Pick<Task, 'id'>,
	userId: string | undefined,
	rootCommentIds: readonly string[],
): Promise<DiffWriteOutcome> {
	if (rootCommentIds.length === 0) {
		return written
	}
	try {
		await actions.resolveBatch({
			taskId: task.id,
			rootCommentIds: [...rootCommentIds],
			resolvedByUserId: userId ?? '',
		}).isPersisted.promise
		return written
	} catch {
		return failed('Could not resolve the comments. They are still open. Try again.')
	}
}

/** What "Send to the agent" posts for open threads, and which threads to resolve once it lands. */
export function diffCommentsMessage(threads: readonly DiffThread[]) {
	const { xml, rootCommentIds } = exportDiffComments(threads)
	return { text: xml, rootCommentIds }
}

/**
 * Reads back a message built by `diffCommentsMessage`, so the thread shows
 * "2 comments on app.ts" rather than the XML the agent receives.
 */
export function parseDiffCommentMessage(
	text: string,
): { file: string | null; comments: Array<{ quote: string; lines: string[] }> } | null {
	const body = text.trim().match(/^<diff_comments>\n([\s\S]*)\n<\/diff_comments>$/)?.[1]
	if (body === undefined) return null
	const comments = [
		...body.matchAll(
			/<diff_comment [^>]*path="([^"]*)" start_line="(\d+)"[^>]*>\n([\s\S]*?)\n\s*<\/diff_comment>/g,
		),
	].map((match) => ({
		path: unescapeXml(match[1] ?? ''),
		quote: `${unescapeXml(match[1] ?? '')}:${match[2]}`,
		// The selected lines are for the agent; the thread shows only what people wrote.
		lines: (match[3] ?? '')
			.replace(/<selected_diff>[\s\S]*?<\/selected_diff>/, '')
			.split('\n')
			.map((line) => unescapeXml(line.trim()))
			.filter((line) => line && line !== 'read the current file before acting'),
	}))
	if (comments.length === 0) return null
	const paths = new Set(comments.map((comment) => comment.path))
	const [only] = paths
	return {
		file: paths.size === 1 && only ? basename(only) : null,
		comments: comments.map(({ quote, lines }) => ({ quote, lines })),
	}
}

function unescapeXml(value: string): string {
	return value
		.replaceAll('&lt;', '<')
		.replaceAll('&gt;', '>')
		.replaceAll('&quot;', '"')
		.replaceAll('&apos;', "'")
		.replaceAll('&amp;', '&')
}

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
