import type { ContextCompactionPayload } from '@humanlayer/ui/components/conversation-stream'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Match } from 'effect'
import type { FC } from 'react'

import { useSessionDetail } from '@/components/session-detail/session-detail-context'

import { WiredContextCompactionRow as WiredContextCompactionRowUi } from './WiredContextCompactionRow.ui'

/** Compaction boundary row wired to its persisted summary and the shared focus/expansion stores. */
export const WiredContextCompactionRow: FC<{
	eventId: string
	payload: ContextCompactionPayload
	isFocused: boolean
	onFocusChange: (eventId: string | null, source: 'mouse' | 'keyboard') => void
	shouldIgnoreMouseEvent: () => boolean
}> = ({ eventId, payload, isFocused, onFocusChange, shouldIgnoreMouseEvent }) => {
	const { conversation } = useSessionDetail()
	const summary = conversation.compactionSummaries.get(eventId)
	return (
		<Island
			component={WiredContextCompactionRowUi}
			props={{ eventId, payload, isFocused, summary, shouldIgnoreMouseEvent }}
			onEmit={(event) =>
				Match.value(event).pipe(
					Match.tag('EnteredPointer', ({ eventId: enteredId }) => onFocusChange(enteredId, 'mouse')),
					Match.tag('LeftPointer', () => onFocusChange(null, 'mouse')),
					Match.exhaustive,
				)
			}
		/>
	)
}
