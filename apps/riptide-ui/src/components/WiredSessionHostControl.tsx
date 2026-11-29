import { Island } from '@humanlayer/ui/effect-ui/Island'

import { WiredSessionHostControl as WiredSessionHostControlUi } from './WiredSessionHostControl.ui'

/**
 * Host display name + rename popover for a session. Derives the name from the
 * session row, saved aliases, and online host records, so it can render both in
 * the breadcrumb (right sidebar collapsed) and in the sidebar header strip
 * (right sidebar open).
 */
export function WiredSessionHostControl({ sessionId, className }: { sessionId: string; className?: string }) {
	return <Island component={WiredSessionHostControlUi} props={{ sessionId, className }} />
}
