import { Island } from '@humanlayer/ui/effect-ui/Island'

import { UnreadSessionsTracker as UnreadSessionsTrackerUi } from './UnreadSessionsTracker.ui'

/**
 * Tracks transitions of sessions into ready_for_input and marks them unread
 * in the in-memory unread store. Renders nothing.
 */
export function UnreadSessionsTracker() {
	return <Island component={UnreadSessionsTrackerUi} props={{}} />
}
