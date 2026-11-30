import { Island } from '@humanlayer/ui/effect-ui/Island'
import { memo } from 'react'

import { useSessionDetail } from '@/components/session-detail/session-detail-context'

import { WiredAgentGroupEventRow as WiredAgentGroupEventRowUi } from './WiredAgentGroupEventRow.ui'

export interface WiredAgentGroupEventRowProps {
	parentAgentEventId: string
	sessionId: string
}

/**
 * Wired agent-group row. The virtualized parent passes only stable identifiers;
 * this leaf queries its parent event and reads the remaining session/group data
 * at the surface that renders it.
 */
export const WiredAgentGroupEventRow = memo(
	function WiredAgentGroupEventRow({ parentAgentEventId, sessionId }: WiredAgentGroupEventRowProps) {
		const sessionDetail = useSessionDetail()

		return (
			<Island
				component={WiredAgentGroupEventRowUi}
				islandKey={`wired-agent-row:${parentAgentEventId}`}
				props={{ parentAgentEventId, sessionId, sessionDetail }}
			/>
		)
	},
	(previous, next) =>
		previous.parentAgentEventId === next.parentAgentEventId && previous.sessionId === next.sessionId,
)
