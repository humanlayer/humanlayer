import { Island } from '@humanlayer/ui/effect-ui/Island'
import { use } from 'react'

import type { RiptideStreamDB } from '@/collections/stream'
import { SessionDetailContext } from '@/components/session-detail/session-detail-context'

import { StreamingThinkingRow as StreamingThinkingRowUi, StreamingThinkingRowEvents } from './StreamingThinkingRow.ui'

export function StreamingThinkingRow({
	conversationEventId,
	db,
	messageSeq,
	blockSeq,
}: {
	conversationEventId: string
	db: RiptideStreamDB
	messageSeq: number
	blockSeq: number
}) {
	const sessionDetail = use(SessionDetailContext)
	return (
		<Island
			component={StreamingThinkingRowUi}
			props={{
				conversationEventId,
				db,
				messageSeq,
				blockSeq,
				sessionTaskId: sessionDetail?.session.task_id ?? null,
			}}
			onEmit={(event) =>
				StreamingThinkingRowEvents.match(event, {
					RequestedOpenArtifact: ({ artifactId }) =>
						sessionDetail?.artifactPanel.handleArtifactClick(artifactId),
				})
			}
			islandKey={`streaming-thinking-${conversationEventId}`}
		/>
	)
}
