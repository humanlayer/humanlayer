import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { HotkeyScope } from '@/hooks/hotkeys/scopes'
import type { SessionArtifact } from '@/utils/sidebar-transforms'

import {
	ArtifactSwitcherPopover as ArtifactSwitcherPopoverUi,
	ArtifactSwitcherPopoverEvents,
} from './ArtifactSwitcherPopover.ui'

export interface ArtifactSwitcherPopoverProps {
	artifacts: SessionArtifact[]
	selectedArtifactId: string | null
	onArtifactSelect: (id: string) => void
	/** Map of artifact id → count of open unresolved comments, shown next to each row. */
	commentCounts: Record<string, number>
	/**
	 * Host-surface hotkey scopes where ⇧A opens this instance. Every host must
	 * name its own scopes — the sidebar passes the page scopes plus
	 * ARTIFACT_PANEL, the fullscreen panel passes only its own scope so the
	 * sidebar instance still mounted behind the overlay does not also toggle.
	 */
	toggleHotkeyScopes: HotkeyScope[]
}

export function ArtifactSwitcherPopover({
	artifacts,
	selectedArtifactId,
	onArtifactSelect,
	commentCounts,
	toggleHotkeyScopes,
}: ArtifactSwitcherPopoverProps) {
	return (
		<Island
			component={ArtifactSwitcherPopoverUi}
			props={{ artifacts, selectedArtifactId, commentCounts, toggleHotkeyScopes }}
			onEmit={(event) =>
				ArtifactSwitcherPopoverEvents.match(event, {
					RequestedSelectArtifact: ({ id }) => onArtifactSelect(id),
				})
			}
		/>
	)
}
