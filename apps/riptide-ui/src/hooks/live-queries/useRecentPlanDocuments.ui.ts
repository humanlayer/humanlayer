import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Stream } from 'effect'

import { SyncBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

import {
	type RecentPlanDocumentsInput,
	RecentPlanDocumentsState,
	recentPlanDocumentsQuery,
	selectRecentPlanDocuments,
} from './useRecentPlanDocuments'

const refetchArtifactsMetadata = () => {
	void readBridge(SyncBridge)?.artifactsMetadataCollection.utils.refetch()
}

// `useRecentPlanDocuments(input)` as a Stream of its state. Key the Subscription on the input's primitives:
//   Subscription.make('recentPlans', [expanded, userId, organizationId], ([expanded, userId, organizationId]) =>
//     recentPlanDocumentsStream({ expanded, userId, organizationId }).pipe(Stream.map(toMessage)))
// The Error state's `retry` is a function: hold the state with `opaque<RecentPlanDocumentsState>()`.
export const recentPlanDocumentsStream = (input: RecentPlanDocumentsInput): Stream.Stream<RecentPlanDocumentsState> => {
	const enabled = input.expanded && input.userId !== null && input.organizationId !== null
	return syncLiveQueryStream((q, sync) => recentPlanDocumentsQuery(q, sync, input)).pipe(
		Stream.map((read): RecentPlanDocumentsState => {
			if (!enabled) return RecentPlanDocumentsState.Disabled()
			if (read.isError) return RecentPlanDocumentsState.Error({ retry: refetchArtifactsMetadata })
			if (!read.isReady) return RecentPlanDocumentsState.Loading()
			return RecentPlanDocumentsState.Ready({ documents: selectRecentPlanDocuments(read.data ?? []) })
		}),
	)
}
