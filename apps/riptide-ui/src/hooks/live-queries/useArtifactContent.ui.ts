import { eq } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

// `useArtifactContent(artifactId)` as a Stream of `{ artifact, isLoading }`. Key the Subscription on `artifactId`
// (null while the panel is closed). Falls back to the metadata collection, with empty content, while the full
// collection has not synced the record yet (S3-stored artifacts); the fallback query runs only while that is so.
export const artifactContentStream = (artifactId: string | null) =>
	syncLiveQueryStream((q, { artifactsCollection }) =>
		artifactId
			? q.from({ artifacts: artifactsCollection }).where(({ artifacts }) => eq(artifacts.id, artifactId))
			: undefined,
	).pipe(
		Stream.switchMap((full) => {
			const found = full.data?.[0]
			if (found || !artifactId) {
				return Stream.make({ artifact: found ?? null, isLoading: full.isLoading })
			}
			return syncLiveQueryStream((q, { artifactsMetadataCollection }) =>
				q
					.from({ artifacts: artifactsMetadataCollection })
					.where(({ artifacts }) => eq(artifacts.id, artifactId)),
			).pipe(
				Stream.map((meta) => {
					const fallback = meta.data?.[0]
					if (!fallback) {
						return { artifact: null, isLoading: full.isLoading }
					}
					return { artifact: Object.assign({}, fallback, { content: '' }), isLoading: full.isLoading }
				}),
			)
		}),
	)
