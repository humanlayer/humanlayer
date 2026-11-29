import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import { CompactedHistoryRow as CompactedHistoryRowUi } from './CompactedHistoryRow.ui'

/**
 * Collapsed header standing in for the events a context compaction summarized
 * away. Expanding (click or h/l) reveals the newest page of them below it, up to
 * the boundary row; older events stay truncated until "Show older" is pressed.
 */
export const CompactedHistoryRow: FC<{
	/** Expansion/focus id (`compacted-<boundary event id>`). */
	id: string
	eventCount: number
	/** Newest folded events currently rendered below the header. */
	revealedCount: number
	isExpanded: boolean
}> = ({ id, eventCount, revealedCount, isExpanded }) => (
	<Island component={CompactedHistoryRowUi} props={{ id, eventCount, revealedCount, isExpanded }} />
)
