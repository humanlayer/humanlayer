import type { ProjectedCommentThread } from '@humanlayer/ui/artifact-viewer-v2'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { ArtifactReviewDelivery } from '../ArtifactViewerV2'
import { ArtifactThreadDelivery as ArtifactThreadDeliveryUi } from './ArtifactThreadDelivery.ui'

/**
 * Wired per-thread delivery leaf, composed by the rail into every OPEN root
 * thread's delivery slot. Binds one root thread to the shared capability, the
 * immediate send/queue dispatcher. Per-thread delivery is intentionally send
 * only; send-and-resolve remains a bulk-review action. Intentionally NOT in the
 * command palette; the control lives on the visible thread card only.
 */
export function ArtifactThreadDelivery({
	artifactId,
	fileName,
	delivery,
	thread,
}: {
	artifactId: string
	fileName: string
	delivery: ArtifactReviewDelivery
	thread: ProjectedCommentThread
}) {
	return (
		<Island
			component={ArtifactThreadDeliveryUi}
			props={{ artifactId, fileName, delivery, thread }}
			islandKey={`artifact-thread-delivery-${thread.root.id}`}
		/>
	)
}
