import type { ArtifactViewMode } from '@humanlayer/ui/components/artifact-viewer'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import { HOTKEY_SCOPES, type HotkeyScope } from '../hooks/hotkeys/scopes'
import { ArtifactViewerPanelContent, ArtifactViewerPanelEvents } from './ArtifactViewerPanel.ui'

export type PanelSize = 'hidden' | 'half' | 'full'
export type ViewMode = ArtifactViewMode

export interface ArtifactViewerPanelProps {
	/** Artifact content to display */
	content: string
	/** File name for display and markdown detection */
	fileName?: string
	/** Artifact ID for cloud actions */
	artifactId?: string | null
	/** Storage type of the artifact ('postgres' | 's3') */
	storageType?: string
	/** File path relative to working directory */
	filePath?: string
	/** Share key from artifact record (null if never shared) */
	shareKey?: string | null
	/** Whether sharing is currently enabled */
	shareEnabled?: boolean
	/** Whether the current user is the artifact owner */
	isOwner?: boolean
	/** Panel size state - controlled */
	size: PanelSize
	/** Callback when panel size changes */
	onSizeChange: (size: PanelSize) => void
	/** Optional: controlled view mode */
	view?: ViewMode
	/** Optional: callback when view mode changes */
	onViewChange?: (view: ViewMode) => void
	/** Optional: hotkey scope for panel-specific hotkeys (defaults to ARTIFACT_PANEL) */
	hotkeyScope?: HotkeyScope
	/** Optional: callback when panel should close (e.g., escape key) */
	onClose?: () => void
	/** Additional class name */
	className?: string
	/** Task ID */
	taskId: string
	/** Resource owner user ID — required for wired comment support */
	resourceOwnerUserId?: string
	/** When true, hides shareable link actions (org has disabled the feature) */
	hideShareableLinkOption: boolean
}

/**
 * A slide-out panel for viewing artifacts with hotkey support.
 *
 * Hotkeys (active when panel is open, in hotkeyScope):
 * - h/l: Cycle view mode (rendered ↔ raw)
 * - j/k: Scroll content
 * - shift+g: Jump to bottom
 * - esc: Close panel
 */
export function ArtifactViewerPanel({
	content,
	fileName,
	artifactId,
	storageType,
	filePath,
	size,
	onSizeChange,
	view,
	onViewChange,
	hotkeyScope = HOTKEY_SCOPES.ARTIFACT_PANEL,
	onClose,
	className,
	taskId,
	resourceOwnerUserId,
}: ArtifactViewerPanelProps) {
	// Render content only when visible
	if (size === 'hidden') {
		return null
	}

	return (
		<Island
			key={artifactId}
			component={ArtifactViewerPanelContent}
			props={{
				content,
				fileName,
				artifactId,
				storageType,
				filePath,
				size,
				view,
				canChangeView: onViewChange !== undefined,
				hotkeyScope,
				canClose: onClose !== undefined,
				class: className,
				taskId,
				resourceOwnerUserId,
			}}
			onEmit={(event) =>
				ArtifactViewerPanelEvents.match(event, {
					ChangedSize: ({ size: nextSize }) => onSizeChange(nextSize),
					ChangedView: ({ view: nextView }) => onViewChange?.(nextView),
					RequestedClose: () => onClose?.(),
				})
			}
		/>
	)
}
