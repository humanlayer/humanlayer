import { Island } from '@humanlayer/ui/effect-ui/Island'

import { TerminalPanel as TerminalPanelUi, TerminalPanelEvents } from '@/minimalist/components/TerminalPanel.ui'
import { useMinimalistDark } from '@/minimalist/lib/color-scheme'
import { useUi } from '@/minimalist/lib/ui-state'

/**
 * The task's shell, docked under the session. Drag the top edge to resize it. The shell keeps
 * running when the panel closes, so reopening it picks up the same session.
 */
export function TerminalPanel({
	storageKey,
	directory,
	onClose,
}: {
	storageKey: string
	directory: string
	onClose: () => void
}) {
	const dark = useMinimalistDark()
	const { showToast } = useUi()
	return (
		<Island
			component={TerminalPanelUi}
			props={{ storageKey, directory, dark }}
			onEmit={(event) =>
				TerminalPanelEvents.match(event, {
					RequestedClose: () => onClose(),
					RequestedToast: ({ text }) => showToast(text),
				})
			}
		/>
	)
}
