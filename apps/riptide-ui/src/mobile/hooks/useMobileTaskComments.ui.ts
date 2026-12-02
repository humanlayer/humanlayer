import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { parseAnchorV2 } from '@humanlayer/ui/artifact-viewer-v2'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { partitionCommentRowsByRootFormat } from '@humanlayer/ui/lib/artifact-comment-format'
import { formatAllThreadsForLlm, RESOLVED_COMMENTS_NOTE } from '@humanlayer/ui/lib/comment-utils'
import { and, eq } from '@tanstack/db'
import { Effect, Stream } from 'effect'

import { SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { readApi } from '@/effect-ui/query.ui'
import type { OrgMember } from '@/hooks/useOrgMembers.ui'
import { isThreadUnread, useCommentSeenStore } from '@/mobile/hooks/commentSeenStore'

type Threads = Parameters<typeof formatAllThreadsForLlm>[0]['threads']

// Unresolved V2 threads grouped by artifact id.
export type MobileTaskCommentThreads = ReadonlyMap<string, Threads>

export interface MobileTaskCommentsDerived {
	/** Unresolved V2 threads across every artifact of the task. */
	readonly unresolvedCount: number
	/** Threads with agent/teammate activity the user hasn't viewed yet. */
	readonly unreadCount: number
	/** Artifacts with at least one unread thread. */
	readonly unreadArtifactIds: ReadonlySet<string>
	readonly threadsByArtifactId: MobileTaskCommentThreads
}

// `useMobileTaskComments(taskId)` as streams, pure functions and one Command body. The consumer's Model holds
// `comments: opaque<ArtifactComment[]>()`, `filenameByArtifactId: opaque<ReadonlyMap<string, string>>()`,
// `lastSeenByThread: opaque<Record<string, number>>()`, plus the org members (`orgMembersStream`) and the user id
// (`userInfoStream`) it already reads. Key the first two Subscriptions on `taskId` (`string | null`):
//   Subscription.make('task-comments', [taskId], ([taskId]) => mobileTaskCommentRowsStream(taskId).pipe(Stream.map(toMessage)))
//   Subscription.make('task-artifact-names', [taskId], ([taskId]) => mobileTaskArtifactNamesStream(taskId).pipe(Stream.map(toMessage)))
//   Subscription.make('comment-seen', mobileCommentSeenStream().pipe(Stream.map(toMessage)))
// Then, in `update` or `view`: `mobileTaskCommentsOf(...)`, `formatMobileTaskComments(...)` at send time and
// `ResolveAllMobileTaskComments` as a Command body.
export const mobileTaskCommentRowsStream = (taskId: string | null | undefined): Stream.Stream<ArtifactComment[]> =>
	syncLiveQueryStream((q, sync) =>
		taskId
			? q
					.from({ comments: sync.artifactCommentsCollection })
					.where(({ comments }) => eq(comments.task_id, taskId))
			: undefined,
	).pipe(
		// SAFETY: the comments collection holds ArtifactComment rows.
		Stream.map((read) => (read.data ?? []) as ArtifactComment[]),
	)

// The artifact id -> file name map of the task's live artifacts.
export const mobileTaskArtifactNamesStream = (
	taskId: string | null | undefined,
): Stream.Stream<ReadonlyMap<string, string>> =>
	syncLiveQueryStream((q, sync) =>
		taskId
			? q
					.from({ artifacts: sync.artifactsMetadataCollection })
					.where(({ artifacts }) => and(eq(artifacts.task_id, taskId), eq(artifacts.is_deleted, false)))
					.select(({ artifacts }) => ({ id: artifacts.id, file_name: artifacts.file_name }))
			: undefined,
	).pipe(
		Stream.map((read) => {
			const map = new Map<string, string>()
			for (const artifact of read.data ?? []) {
				map.set(artifact.id, artifact.file_name)
			}
			return map
		}),
	)

// `useCommentSeenStore((s) => s.lastSeenByThread)`.
export const mobileCommentSeenStream = () => zustandStream(useCommentSeenStore, (state) => state.lastSeenByThread)

// The hook's `userLookup`: member id -> display name.
const userLookupOf = (membersMap: ReadonlyMap<string, OrgMember>) => {
	const map = new Map<string, { displayName?: string }>()
	for (const [id, member] of membersMap) {
		map.set(id, {
			displayName: [member.firstName, member.lastName].filter(Boolean).join(' ') || member.email,
		})
	}
	return map
}

// Unresolved threads grouped by artifact (same thread shape as desktop's useSelectedArtifactComments, computed for
// every artifact at once).
export const mobileTaskCommentThreadsOf = (comments: readonly ArtifactComment[]): MobileTaskCommentThreads => {
	const v2Comments = partitionCommentRowsByRootFormat([...comments]).v2
	const byId = new Map(v2Comments.map((comment) => [comment.id, comment]))
	const active = v2Comments.filter((comment) => !comment.is_deleted)
	const repliesByRoot = new Map<string, ArtifactComment[]>()
	for (const comment of active) {
		if (!comment.reply_to_comment_id) {
			continue
		}
		const rootId = mobileThreadRootId(comment, byId)
		if (!rootId) {
			continue
		}
		const replies = repliesByRoot.get(rootId)
		if (replies) {
			replies.push(comment)
		} else {
			repliesByRoot.set(rootId, [comment])
		}
	}
	const roots = active.filter((comment) => !comment.reply_to_comment_id && !comment.is_resolved).sort(compareComments)

	const groups = new Map<string, Threads>()
	for (const root of roots) {
		const replies = (repliesByRoot.get(root.id) ?? []).sort(compareComments)
		const anchor = parseAnchorV2(root.anchor_json)
		const thread = {
			markdownContext: anchor
				? {
						previousMarkdown: anchor.start.previousBlockText,
						currentMarkdown: anchor.selectedText,
						nextMarkdown: anchor.end.nextBlockText,
					}
				: null,
			rootComment: {
				id: root.id,
				contentText: root.content_text,
				isResolved: root.is_resolved,
				createdByUserId: root.created_by_user_id,
			},
			replies: replies.map((reply) => ({
				id: reply.id,
				contentText: reply.content_text,
				isResolved: reply.is_resolved,
				createdByUserId: reply.created_by_user_id,
			})),
		}
		const group = groups.get(root.artifact_id)
		if (group) {
			group.push(thread)
		} else {
			groups.set(root.artifact_id, [thread])
		}
	}
	return groups
}

// Resolved comments do not contribute to unread state, but a new unresolved reply can surface activity on a
// previously resolved thread.
const unreadStateOf = (
	comments: readonly ArtifactComment[],
	lastSeenByThread: Record<string, number>,
	userId: string | null | undefined,
) => {
	const v2Comments = partitionCommentRowsByRootFormat([...comments]).v2
	const active = v2Comments.filter((comment) => !comment.is_deleted)
	const byId = new Map(v2Comments.map((comment) => [comment.id, comment]))
	const roots = active.filter((comment) => !comment.reply_to_comment_id)
	const artifactIds = new Set<string>()
	let count = 0
	for (const root of roots) {
		const replies = active.filter((comment) => mobileThreadRootId(comment, byId) === root.id)
		if (isThreadUnread(lastSeenByThread, userId, root, replies)) {
			count++
			artifactIds.add(root.artifact_id)
		}
	}
	return { unreadCount: count, unreadArtifactIds: artifactIds }
}

// Everything `useMobileTaskComments` returned except its two functions.
export const mobileTaskCommentsOf = (input: {
	readonly comments: readonly ArtifactComment[]
	readonly lastSeenByThread: Record<string, number>
	readonly userId: string | null | undefined
}): MobileTaskCommentsDerived => {
	const threadsByArtifactId = mobileTaskCommentThreadsOf(input.comments)
	const { unreadCount, unreadArtifactIds } = unreadStateOf(input.comments, input.lastSeenByThread, input.userId)
	return {
		unresolvedCount: [...threadsByArtifactId.values()].reduce((count, threads) => count + threads.length, 0),
		unreadCount,
		unreadArtifactIds,
		threadsByArtifactId,
	}
}

// `getFormattedCommentsWithResolvedNote()`: the LLM-formatted unresolved threads per artifact with the resolved note
// appended (the send flow resolves them in the same action). Null when there is nothing to send.
export const formatMobileTaskComments = (input: {
	readonly threadsByArtifactId: MobileTaskCommentThreads
	readonly filenameByArtifactId: ReadonlyMap<string, string>
	readonly membersMap: ReadonlyMap<string, OrgMember>
}): string | null => {
	if (input.threadsByArtifactId.size === 0) {
		return null
	}
	const userLookup = userLookupOf(input.membersMap)
	// The resolved note goes INSIDE each <comments> block, matching the shape desktop's
	// useSelectedArtifactCommentActions produces for its single-artifact block.
	const blocks = [...input.threadsByArtifactId.entries()].map(([artifactId, threads]) =>
		formatAllThreadsForLlm({
			artifactFilename: input.filenameByArtifactId.get(artifactId),
			threads,
			userLookup,
		}).replace('</comments>', `\n\n${RESOLVED_COMMENTS_NOTE}\n</comments>`),
	)
	return blocks.join('\n\n')
}

// `resolveAll()`: resolves all unresolved comments on every artifact that has any. Each artifact resolves on its own,
// so one failure leaves the others going.
export const resolveAllMobileTaskComments = (threadsByArtifactId: MobileTaskCommentThreads): Effect.Effect<void> =>
	Effect.forEach(
		[...threadsByArtifactId],
		([artifactId, threads]) => {
			const rootCommentIds = threads
				.map((thread) => thread.rootComment.id)
				.filter((id): id is string => id != null)
			if (rootCommentIds.length === 0) {
				return Effect.void
			}
			return Effect.tryPromise(async () => {
				const response = await readApi().client.comments.resolveBatch({ artifactId, rootCommentIds })
				await readBridge(SyncInternalBridge)?.confirmTx.artifactComments(response.transactionId)
			}).pipe(
				Effect.catchCause((cause) =>
					Effect.logError('Could not resolve the task comments of an artifact', cause),
				),
			)
		},
		{ concurrency: 'unbounded', discard: true },
	)

export function compareComments(a: ArtifactComment, b: ArtifactComment): number {
	return Number(a.created_at - b.created_at) || a.id.localeCompare(b.id)
}

export function mobileThreadRootId(row: ArtifactComment, byId: ReadonlyMap<string, ArtifactComment>): string | null {
	let current = row
	const seen = new Set([row.id])
	while (current.reply_to_comment_id) {
		const parent = byId.get(current.reply_to_comment_id)
		if (!parent || seen.has(parent.id)) return null
		seen.add(parent.id)
		current = parent
	}
	return current.id === row.id ? null : current.id
}
