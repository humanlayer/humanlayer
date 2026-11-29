import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { AgentConnection } from '@/hooks/stores/agentConnectionsStore'
import type { CodingAgent } from '@/integrations/desktop/diagnostics'

import { WiredLocalAgentRow as WiredLocalAgentRowUi, WiredLocalAgentRowEvents } from './WiredLocalAgentRow.ui'

export function WiredLocalAgentRow({
	agent,
	localHostId,
	connection,
	isChecking,
	probeError,
	onCheck,
}: {
	agent: CodingAgent
	localHostId: string | null
	connection: AgentConnection | undefined
	isChecking: boolean
	probeError: string | null
	onCheck: (path: string | null) => void
}) {
	return (
		<Island
			component={WiredLocalAgentRowUi}
			props={{ agent, localHostId, connection, isChecking, probeError }}
			islandKey={`local-agent-row-${agent}`}
			onEmit={(event) =>
				WiredLocalAgentRowEvents.match(event, {
					RequestedCheck: ({ path }) => onCheck(path),
				})
			}
		/>
	)
}
