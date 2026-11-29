import { Island } from '@humanlayer/ui/effect-ui/Island'

import { ZoomHandler as ZoomHandlerUi } from './ZoomHandler.ui'

/**
 * Self-contained component that handles zoom level persistence and restoration.
 * Renders nothing - subscribes to the settings store and applies zoom changes
 * to the desktop webview. Handles both startup restore and live changes.
 */
export function ZoomHandler() {
	return <Island component={ZoomHandlerUi} props={{}} />
}
