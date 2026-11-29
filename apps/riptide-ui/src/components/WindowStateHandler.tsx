import { Island } from '@humanlayer/ui/effect-ui/Island'

import { WindowStateHandler as WindowStateHandlerUi } from './WindowStateHandler.ui'

/**
 * Self-contained component that handles window state persistence.
 * Renders nothing - just sets up the window state listeners.
 * Window restoration is handled in Rust during app setup.
 */
export function WindowStateHandler() {
	return <Island component={WindowStateHandlerUi} props={{}} />
}
