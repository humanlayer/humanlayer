import { Island } from '@humanlayer/ui/effect-ui/Island'

import { SessionFocusSync as SessionFocusSyncUi } from './SessionFocusSync.ui'

// Publishes the visible session to the focus store so global actions (e.g. the command palette
// archive action) target it; cleared on unmount. Must be rendered with `key={sessionId}` so
// navigating between sessions remounts it. Draws nothing.
export function SessionFocusSync({ sessionId }: { sessionId: string }) {
	return <Island component={SessionFocusSyncUi} props={{ sessionId }} islandKey={`session-focus-sync-${sessionId}`} />
}
