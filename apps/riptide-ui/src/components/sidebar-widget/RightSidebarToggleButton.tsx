import { Island } from '@humanlayer/ui/effect-ui/Island'

import { RightSidebarToggleButton as RightSidebarToggleButtonUi } from './RightSidebarToggleButton.ui'

/**
 * Open/close button for the right sidebar, mirroring LeftSidebarToggleButton.
 * The `s` / `⇧S` hotkeys cycle tabs before collapsing; the button is a plain
 * toggle, with the shortcuts surfaced in the tooltip.
 */
export function RightSidebarToggleButton({
	sidebarCollapsed,
	onToggleSidebar,
}: {
	sidebarCollapsed: boolean
	onToggleSidebar: () => void
}) {
	return (
		<Island component={RightSidebarToggleButtonUi} props={{ sidebarCollapsed }} onEmit={() => onToggleSidebar()} />
	)
}
