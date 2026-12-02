import { and, eq } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import type { SessionArtifact } from '@/utils/sidebar-transforms'

interface OpenCommentCountRow {
	artifact_id: string
}

export function countOpenCommentsByArtifact(
	rows: OpenCommentCountRow[],
	artifactIds: ReadonlySet<string>,
): Record<string, number> {
	const counts: Record<string, number> = {}
	for (const row of rows) {
		if (!row.artifact_id || !artifactIds.has(row.artifact_id)) continue
		counts[row.artifact_id] = (counts[row.artifact_id] ?? 0) + 1
	}
	return counts
}

// The open (unresolved, non-deleted) comment rows, as `useArtifactCommentCounts` queried them. Comment sync is
// org-scoped, so the Model keeps the rows and `artifactCommentCounts` scopes them to the shown artifacts in `view`.
export const openCommentRowsStream = () =>
	syncLiveQueryStream((q, { artifactCommentsCollection }) =>
		q
			.from({ comments: artifactCommentsCollection })
			.where(({ comments }) => and(eq(comments.is_resolved, false), eq(comments.is_deleted, false)))
			.select(({ comments }) => ({ artifact_id: comments.artifact_id })),
	).pipe(Stream.map((read) => read.data ?? []))

// `useArtifactCommentCounts(artifacts)`: the count per artifact id from the rows `openCommentRowsStream` delivered.
export const artifactCommentCounts = (
	rows: ReadonlyArray<{ readonly artifact_id: string }>,
	artifacts: ReadonlyArray<SessionArtifact>,
): Record<string, number> => {
	const artifactIds = new Set(artifacts.map((a) => a.id).filter((id): id is string => !!id))
	return countOpenCommentsByArtifact([...rows], artifactIds)
}
