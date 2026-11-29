import { exportFeedbackMarkdown, type ProjectedCommentThread } from '@humanlayer/ui/artifact-viewer-v2'

// `useBulkArtifactDelivery(...)` over the controller's open-thread projection, for the delivery helpers of
// `useArtifactFeedbackDelivery.ui`: the hook only fed the shared delivery state machine this exporter.
//   deliverArtifactFeedback({ artifactId, capability, mode, exportFeedback: bulkArtifactFeedbackExporter({ artifactId, fileName, threads }), resolveBatch })
// `copyArtifactFeedback(exporter)` and the progress transitions take the same exporter. Exports every open thread.
export const bulkArtifactFeedbackExporter =
	({
		artifactId,
		fileName,
		threads,
	}: {
		readonly artifactId: string
		readonly fileName: string
		readonly threads: readonly ProjectedCommentThread[]
	}) =>
	() =>
		exportFeedbackMarkdown({ artifactId, fileName }, threads)
