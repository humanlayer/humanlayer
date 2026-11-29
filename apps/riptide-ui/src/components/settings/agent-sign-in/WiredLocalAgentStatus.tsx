import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { AgentConnection } from '@/hooks/stores/agentConnectionsStore'
import type { CodingAgent } from '@/integrations/desktop/diagnostics'

import { WiredLocalAgentStatus as WiredLocalAgentStatusUi } from './WiredLocalAgentStatus.ui'

export function WiredLocalAgentStatus({
	agent,
	connection,
	isChecking,
	probeError,
}: {
	agent: CodingAgent
	connection: AgentConnection | undefined
	isChecking: boolean
	probeError: string | null
}) {
	return (
		<Island
			component={WiredLocalAgentStatusUi}
			props={{ agent, connection, isChecking, probeError }}
			islandKey={`local-agent-status-${agent}`}
		/>
	)
}
