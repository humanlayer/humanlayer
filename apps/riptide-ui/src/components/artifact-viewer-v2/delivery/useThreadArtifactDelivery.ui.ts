import { exportThreadFeedbackMarkdown, type ProjectedCommentThread } from '@humanlayer/ui/artifact-viewer-v2'

// `useThreadArtifactDelivery(...)` for one open root thread, for the delivery helpers of `useArtifactFeedbackDelivery.ui`:
// the hook only fed the shared delivery state machine this exporter. The payload is the root plus all its replies, never
// siblings, and the exporter returns null once the root is resolved or deleted, so a stale control fails visibly.
//   deliverArtifactFeedback({ artifactId, capability, mode, exportFeedback: threadArtifactFeedbackExporter({ artifactId, fileName, thread }), resolveBatch })
export const threadArtifactFeedbackExporter =
	({
		artifactId,
		fileName,
		thread,
	}: {
		readonly artifactId: string
		readonly fileName: string
		readonly thread: ProjectedCommentThread
	}) =>
	() =>
		exportThreadFeedbackMarkdown({ artifactId, fileName }, thread)
