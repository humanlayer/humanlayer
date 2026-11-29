import { Island } from '@humanlayer/ui/effect-ui/Island'

import { LeftSidebarToggleButton as LeftSidebarToggleButtonUi } from './LeftSidebarToggleButton.ui'

export function LeftSidebarToggleButton({
	sidebarCollapsed,
	onToggleSidebar,
}: {
	sidebarCollapsed: boolean
	onToggleSidebar: () => void
}) {
	return (
		<Island component={LeftSidebarToggleButtonUi} props={{ sidebarCollapsed }} onEmit={() => onToggleSidebar()} />
	)
}
