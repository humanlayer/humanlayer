import { Island } from '@humanlayer/ui/effect-ui/Island'

import { WiredFirstSessionHotkeysGuide as WiredFirstSessionHotkeysGuideUi } from './WiredFirstSessionHotkeysGuide.ui'

/**
 * Opens the Hotkeys Guide (with its interactive playground) once, on the
 * user's first visit to a session page after they have launched five sessions.
 * It mounts inside SessionDetailProvider after session content has painted and
 * waits a beat more. After that, shift+? reopens it.
 */
export function WiredFirstSessionHotkeysGuide() {
	return <Island component={WiredFirstSessionHotkeysGuideUi} props={{}} />
}
