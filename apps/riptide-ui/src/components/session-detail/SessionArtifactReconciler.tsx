import { Island } from '@humanlayer/ui/effect-ui/Island'
import { useSearch } from '@tanstack/react-router'

import { useSessionDetail } from '@/components/session-detail/session-detail-context'

import { SessionArtifactReconciler as SessionArtifactReconcilerUi } from './SessionArtifactReconciler.ui'

// Reconciles the global, persisted artifact-viewer selection with the current session.
// Mounted with `key={sessionId}` so navigating between sessions remounts it and re-runs
// the mount-time reconcile (the session detail page itself is not remounted on param changes).
// When a deep-link artifact is present, DeepLinkArtifactApplier owns the selection, so this skips
// to avoid clobbering it. Draws nothing.
export function SessionArtifactReconciler() {
	const { artifactPanel } = useSessionDetail()
	const { artifactId: deepLinkArtifactId } = useSearch({ from: '/_app/sessions/$sessionId' })

	return (
		<Island
			component={SessionArtifactReconcilerUi}
			props={{
				deepLinkArtifactId,
				sidebarTab: artifactPanel.sidebarTab,
				savedArtifactId: artifactPanel.savedArtifactId,
			}}
		/>
	)
}
