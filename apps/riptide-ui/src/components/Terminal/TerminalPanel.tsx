import { Island } from '@humanlayer/ui/effect-ui/Island'

import { TerminalPanel as TerminalPanelUi, TerminalPanelEvents } from './TerminalPanel.ui'

export interface TerminalPanelProps {
	/** Key used for localStorage height persistence (e.g. sessionId or `task-${taskId}`) */
	storageKey: string
	/** Working directory to spawn PTY in */
	workingDirectory: string
	/** Input to send after a newly created PTY starts */
	initialInput?: string
	/** Embedded terminals fill their container and do not expose task-terminal chrome/resize/hotkeys */
	embedded?: boolean
	/**
	 * Fill the parent's height (height:100%) instead of rendering a fixed-pixel panel with its own
	 * drag handle. Defaults to `embedded`. Set this independently of `embedded` to keep task-terminal
	 * chrome (label, close button, hotkeys) while letting an outer Resizable panel control the height.
	 */
	fillHeight?: boolean
	/** Whether the panel is open */
	isOpen: boolean
	/** Called when panel should close */
	onClose: () => void
	/** Called when dragging the collapsed handle should open the panel */
	onOpen: () => void
}

/** The terminal panel is TerminalPanel.ui.ts; this hosts it in the React tree. */
export function TerminalPanel({
	storageKey,
	workingDirectory,
	initialInput,
	embedded,
	fillHeight,
	isOpen,
	onClose,
	onOpen,
}: TerminalPanelProps) {
	return (
		<Island
			component={TerminalPanelUi}
			props={{ storageKey, workingDirectory, initialInput, embedded, fillHeight, isOpen }}
			onEmit={TerminalPanelEvents.match({ RequestedClose: onClose, RequestedOpen: onOpen })}
		/>
	)
}
