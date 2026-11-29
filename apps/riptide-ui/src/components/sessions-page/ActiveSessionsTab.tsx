import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Archive } from 'lucide-react'

import { ActiveSessionsTab as ActiveSessionsTabUi, type ActiveSessionsTabPaletteIcons } from './ActiveSessionsTab.ui'

// The palette's `icon` is a React component until the palette is ported.
const PALETTE_ICONS: ActiveSessionsTabPaletteIcons = { archive: Archive }

/**
 * The Sessions tab on the sessions list page: the active (non-draft,
 * non-archived) owned sessions table. Owns its data, row actions, hotkeys,
 * and the bypass-permissions dialog.
 */
export function ActiveSessionsTab() {
	return <Island component={ActiveSessionsTabUi} props={{ paletteIcons: PALETTE_ICONS }} />
}
