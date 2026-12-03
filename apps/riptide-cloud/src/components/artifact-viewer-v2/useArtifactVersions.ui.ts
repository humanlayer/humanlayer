import { Effect, Stream } from 'effect'
import { hash } from 'ohash'

import { apiQueryStream, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { memberFor, orgMembersStream } from '@/hooks/useOrgMembers.ui'

const VERSION_LIST_STALE_TIME_MS = 30_000

export interface ArtifactVersionOption {
	id: string
	label: string
	createdAt: number
	createdBy: string
	addedLines: number
	removedLines: number
}

export interface ArtifactVersionDiffView {
	options: readonly ArtifactVersionOption[]
	sourceId: string | null
	destinationId: string
	onSourceChange: (id: string) => void
	onDestinationChange: (id: string) => void
	sourceLabel: string | null
	destinationLabel: string
	sourceText: string | null
	destinationText: string | null
	isLoading: boolean
	error: Error | null
	retry: () => void
}

// `useArtifactVersions(...)`'s value without its three callbacks, which are `selectVersionSource`,
// `selectVersionDestination` and `retryArtifactVersions` below.
export type ArtifactVersionsState = Omit<ArtifactVersionDiffView, 'onSourceChange' | 'onDestinationChange' | 'retry'>

export interface VersionSelection {
	readonly sourceId: string
	readonly destinationId: string
}

// The hook's `useState`: the pair each artifact was last compared with. One value in the consumer's Model
// (`opaque<VersionSelectionByArtifact>()`, initial `noVersionSelections`).
export type VersionSelectionByArtifact = ReadonlyMap<string, VersionSelection>

export const noVersionSelections: VersionSelectionByArtifact = new Map()

const withSelection = (
	current: VersionSelectionByArtifact,
	artifactId: string,
	selection: VersionSelection,
): VersionSelectionByArtifact => new Map(current).set(artifactId, selection)

// `onSourceChange(id)` of the hook, as a transition of the consumer's state: the destination stays as it is now.
export const selectVersionSource = (
	current: VersionSelectionByArtifact,
	artifactId: string,
	destinationId: string,
	id: string,
): VersionSelectionByArtifact => withSelection(current, artifactId, { sourceId: id, destinationId })

// `onDestinationChange(id)` of the hook, as a transition: nothing changes while no source is picked.
export const selectVersionDestination = (
	current: VersionSelectionByArtifact,
	artifactId: string,
	sourceId: string | null,
	id: string,
): VersionSelectionByArtifact =>
	sourceId ? withSelection(current, artifactId, { sourceId, destinationId: id }) : current

interface VersionPair {
	readonly options: ReadonlyArray<ArtifactVersionOption>
	readonly sourceId: string | null
	readonly destinationId: string
	readonly listError: Error | null
	readonly listLoading: boolean
}

const isRemote = (id: string | null): id is string => id !== null && id !== 'latest'

const versionQueryStream = (artifactId: string, versionId: string | null, enabled: boolean) =>
	apiQueryStream(({ queryClient, authScope }) => {
		const options = queryClient.artifacts.versions.get.queryOptions({
			input: { artifactId, versionId: isRemote(versionId) ? versionId : artifactId },
		})
		return {
			...options,
			queryKey: [...options.queryKey, authScope ?? null],
			enabled: enabled && isRemote(versionId),
			staleTime: Infinity,
		}
	})

// The version list and the members that name each version's author, as the pair compared now.
const versionPairStream = (
	artifactId: string,
	currentContentHash: string,
	enabled: boolean,
	requestedSelection: VersionSelection | undefined,
): Stream.Stream<VersionPair> =>
	Stream.zipLatestAll(
		orgMembersStream(),
		apiQueryStream(({ queryClient, authScope }) => {
			const listQueryOptions = queryClient.artifacts.versions.list.queryOptions({ input: { artifactId } })
			return {
				...listQueryOptions,
				queryKey: [...listQueryOptions.queryKey, authScope ?? null, currentContentHash],
				enabled,
				staleTime: VERSION_LIST_STALE_TIME_MS,
			}
		}),
	).pipe(
		Stream.map(([members, listQuery]): VersionPair => {
			const options: ArtifactVersionOption[] = listQuery.data
				? [
						{
							...listQuery.data.latest,
							createdBy: 'Current artifact',
							addedLines: 18,
							removedLines: 3,
						},
						...listQuery.data.archived.map((version) => ({
							...version,
							createdBy: memberFor(members, version.createdBy)?.displayName ?? version.createdBy,
							addedLines: 6 + ((version.versionNumber * 7) % 31),
							removedLines: 1 + ((version.versionNumber * 3) % 12),
						})),
					]
				: []
			const validIds = new Set(options.map((option) => option.id))
			const hasValidRequestedPair =
				requestedSelection !== undefined &&
				validIds.has(requestedSelection.sourceId) &&
				validIds.has(requestedSelection.destinationId)
			return {
				options,
				sourceId: hasValidRequestedPair
					? requestedSelection.sourceId
					: (listQuery.data?.archived[0]?.id ?? null),
				destinationId: hasValidRequestedPair ? requestedSelection.destinationId : 'latest',
				listError: listQuery.error,
				listLoading: listQuery.isLoading,
			}
		}),
	)

// `useArtifactVersions({ artifactId, currentContent, enabled })` as a Stream of its value (schema:
// `opaque<ArtifactVersionsState>()`). `requested` is the consumer's `VersionSelectionByArtifact.get(artifactId)`; its two
// ids are primitives, so every input is a Subscription dep:
//   Subscription.make('versions', [artifactId, currentContent, enabled, requested?.sourceId ?? null, requested?.destinationId ?? null],
//     ([artifactId, currentContent, enabled, sourceId, destinationId]) =>
//       artifactVersionsStream({ artifactId, currentContent, enabled, requested: sourceId !== null && destinationId !== null ? { sourceId, destinationId } : undefined })
//         .pipe(Stream.map(ChangedVersions)))
export const artifactVersionsStream = ({
	artifactId,
	currentContent,
	enabled,
	requested,
}: {
	artifactId: string
	currentContent: string
	enabled: boolean
	requested: VersionSelection | undefined
}): Stream.Stream<ArtifactVersionsState> => {
	const pair = versionPairStream(artifactId, hash(currentContent), enabled, requested)
	// The two compared versions are fetched for the ids alone, so a list refresh that keeps the pair keeps their observers.
	const compared = pair.pipe(
		Stream.map((value) => [value.sourceId, value.destinationId] as const),
		Stream.changesWith((left, right) => left[0] === right[0] && left[1] === right[1]),
		Stream.switchMap(([sourceId, destinationId]) =>
			Stream.zipLatestAll(
				versionQueryStream(artifactId, sourceId, enabled),
				versionQueryStream(artifactId, destinationId, enabled),
			),
		),
	)
	return Stream.zipLatestAll(pair, compared).pipe(
		Stream.map(
			([{ options, sourceId, destinationId, listError, listLoading }, [sourceQuery, destinationQuery]]) => ({
				options,
				sourceId,
				destinationId,
				sourceLabel: options.find((option) => option.id === sourceId)?.label ?? null,
				destinationLabel: options.find((option) => option.id === destinationId)?.label ?? 'Latest',
				sourceText: sourceId === 'latest' ? currentContent : (sourceQuery.data?.content ?? null),
				destinationText: destinationId === 'latest' ? currentContent : (destinationQuery.data?.content ?? null),
				isLoading: listLoading || sourceQuery.isLoading || destinationQuery.isLoading,
				error: listError ?? sourceQuery.error ?? destinationQuery.error,
			}),
		),
	)
}

// `retry()` of the hook, for a Command body: refetches the list and each compared version that is not the live content.
export const retryArtifactVersions = (
	artifactId: string,
	sourceId: string | null,
	destinationId: string,
): Effect.Effect<void> =>
	Effect.sync(() => {
		const { queryClient } = readApi()
		const client = readQueryClient()
		const refetch = (queryKey: readonly unknown[]) => {
			void client.refetchQueries({ queryKey, type: 'active' })
		}
		refetch(queryClient.artifacts.versions.list.queryKey({ input: { artifactId } }))
		for (const versionId of [sourceId, destinationId]) {
			if (isRemote(versionId)) {
				refetch(queryClient.artifacts.versions.get.queryKey({ input: { artifactId, versionId } }))
			}
		}
	})
