import type { ArtifactViewMode } from '@humanlayer/ui/components/artifact-viewer'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { SessionArtifact } from '@/utils/sidebar-transforms'

import {
	ArtifactFullscreenPanel as ArtifactFullscreenPanelUi,
	ArtifactFullscreenPanelEvents,
} from './ArtifactFullscreenPanel.ui'

export interface ArtifactInfo {
	id: string
	content?: string | null
	file_name?: string | null
	task_slug?: string | null
	storage_type?: string | null
	last_updated_at?: bigint | null
	share_key?: string | null
	share_enabled?: boolean | null
}

export interface ArtifactFullscreenPanelProps {
	/** Artifact ID - required */
	artifactId: string
	/** Task ID */
	taskId: string
	/** Resource owner user ID - required for comment support */
	resourceOwnerUserId?: string
	/** Artifact data */
	artifact: ArtifactInfo | null
	/** All artifacts available on the host surface, for the header switcher. */
	artifacts: SessionArtifact[]
	/** Switch the fullscreen viewer to another artifact (same handler as the sidebar picker). */
	onArtifactSelect: (id: string) => void
	/** Pre-fetched image URL for S3 artifacts */
	imageUrl: string | null
	/** Whether current user owns this artifact */
	isOwner: boolean
	/** Current view mode (rendered/raw) */
	viewMode: ArtifactViewMode
	/** Callback when view mode changes */
	onViewModeChange: (mode: ArtifactViewMode) => void
	/** Callback to exit fullscreen */
	onClose: () => void
	/** When true, hides shareable link actions (org has disabled the feature) */
	hideShareableLinkOption: boolean
}

/**
 * Fullscreen artifact viewer panel with proper comment positioning.
 *
 * IMPORTANT: This component renders the header OUTSIDE WiredArtifactViewer to ensure
 * comment Y-positions in ArtifactCommentPanel align correctly with artifact content.
 * This matches the layout pattern used in TaskDetailSidebarPanel's fullscreen mode.
 */
export function ArtifactFullscreenPanel({
	artifactId,
	taskId,
	resourceOwnerUserId,
	artifact,
	artifacts,
	onArtifactSelect,
	imageUrl,
	viewMode,
	onViewModeChange,
	onClose,
}: ArtifactFullscreenPanelProps) {
	return (
		<Island
			component={ArtifactFullscreenPanelUi}
			props={{ artifactId, taskId, resourceOwnerUserId, artifact, artifacts, imageUrl, viewMode }}
			onEmit={(event) =>
				ArtifactFullscreenPanelEvents.match(event, {
					RequestedViewMode: ({ mode }) => onViewModeChange(mode),
					RequestedSelectArtifact: ({ id }) => onArtifactSelect(id),
					RequestedClose: () => onClose(),
				})
			}
		/>
	)
}
