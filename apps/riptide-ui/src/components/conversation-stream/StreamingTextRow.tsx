import { Island } from '@humanlayer/ui/effect-ui/Island'
import { use } from 'react'

import type { RiptideStreamDB } from '@/collections/stream'
import { SessionDetailContext } from '@/components/session-detail/session-detail-context'

import { StreamingTextRow as StreamingTextRowUi, StreamingTextRowEvents } from './StreamingTextRow.ui'

export function StreamingTextRow({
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
			component={StreamingTextRowUi}
			props={{
				conversationEventId,
				db,
				messageSeq,
				blockSeq,
				sessionTaskId: sessionDetail?.session.task_id ?? null,
			}}
			onEmit={(event) =>
				StreamingTextRowEvents.match(event, {
					RequestedOpenArtifact: ({ artifactId }) =>
						sessionDetail?.artifactPanel.handleArtifactClick(artifactId),
				})
			}
			islandKey={`streaming-text-${conversationEventId}`}
		/>
	)
}
