import { Island } from '@humanlayer/ui/effect-ui/Island'

import { DeepLinkArtifactApplier as DeepLinkArtifactApplierUi } from './DeepLinkArtifactApplier.ui'

// Mounted with `key={artifactId:commentId:fullscreen}` so changing the deep-link
// target in the URL remounts this and runs onApply once. Renders nothing — it exists
// purely to host the mount-time apply. After applying, it consumes the one-shot
// fullscreen flag while leaving the settled artifact selection in the URL.
export function DeepLinkArtifactApplier({
	artifactId,
	commentId,
	fullscreen,
	onApply,
}: {
	artifactId: string
	commentId: string | undefined
	fullscreen?: boolean
	onApply: (artifactId: string, commentId: string | undefined, fullscreen?: boolean) => void
}) {
	return (
		<Island
			component={DeepLinkArtifactApplierUi}
			props={{ artifactId, commentId, fullscreen }}
			onEmit={(event) => onApply(event.artifactId, event.commentId, event.fullscreen)}
		/>
	)
}
