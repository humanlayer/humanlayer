import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { revisionBase } from '@/minimalist/lib/doc-diff'
import { useRiptideApi } from '@/orpc/client'

const STALE_TIME_MS = 4 * 60 * 60 * 1000

/**
 * A document's saved versions: reading an older one as it was, and comparing the latest with the
 * text from before the agent's latest revision. Versions load quietly; a failure shows in place.
 */
export function useDocHistory({ id: artifactId, last_updated_at }: Pick<TaskArtifact, 'id' | 'last_updated_at'>) {
	const { queryClient: orpc } = useRiptideApi()
	const list = orpc.artifacts.versions.list.queryOptions({ input: { artifactId }, context: { silent: true } })
	const versions = useQuery({
		...list,
		// A save while the artifact is open can add a version.
		queryKey: [...list.queryKey, last_updated_at?.toString()],
		placeholderData: keepPreviousData,
		retry: false,
	}).data
	const version = (versionId: string | null, enabled: boolean) => ({
		...orpc.artifacts.versions.get.queryOptions({
			input: { artifactId, versionId: versionId ?? '' },
			context: { silent: true },
		}),
		enabled: enabled && versionId !== null,
		// A version never changes, but the signed link to its file expires.
		staleTime: STALE_TIME_MS,
		retry: false,
	})

	const [readingId, setReadingId] = useState<string | null>(null)
	const reading = useQuery(version(readingId, true))
	const [comparing, setComparing] = useState(false)
	const texts = versions?.archived.filter((archived) => archived.storageType !== 's3') ?? []
	const base = revisionBase(texts)
	const compared = useQuery(version(base?.id ?? null, comparing))

	return {
		versions,
		/** The older version on screen, or null while the latest is. */
		readingId,
		read: setReadingId,
		old: reading.data,
		oldFailed: reading.isError,
		oldLoading: readingId !== null && reading.isPending,
		/** What "Show changes" compares against; null until there is an earlier version. */
		base,
		comparing: comparing && base !== null,
		compare: setComparing,
		baseContent: compared.data?.content,
		baseFailed: compared.isError,
	}
}

export type DocHistory = ReturnType<typeof useDocHistory>
