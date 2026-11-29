import type { InitialQueryBuilder } from '@tanstack/db'
import { eq, useLiveQuery } from '@tanstack/react-db'

import { type SyncContextValue, useSync } from '@/components/providers/SyncProvider'

export const taskArtifactsPrefetchQuery = (
	q: InitialQueryBuilder,
	{ artifactsCollection }: SyncContextValue,
	taskId: string | null | undefined,
) =>
	taskId
		? q.from({ artifacts: artifactsCollection }).where(({ artifacts }) => eq(artifacts.task_id, taskId))
		: undefined

/**
 * Prefetches full artifact content (including body) for a task into TanStack DB's local store.
 * This ensures that when the user clicks an artifact to view it, the content is already
 * available locally and renders instantly instead of waiting for an Electric sync round-trip.
 *
 * Non-blocking — callers don't depend on this data for rendering.
 */
export function useTaskArtifactsPrefetch(taskId: string | null | undefined) {
	const sync = useSync()
	const { artifactsCollection } = sync

	useLiveQuery((q) => taskArtifactsPrefetchQuery(q, sync, taskId), [artifactsCollection, taskId])
}
