import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { AgentConnection } from '@/hooks/stores/agentConnectionsStore'
import type { CodingAgent } from '@/integrations/desktop/diagnostics'

import { AgentPanel as AgentPanelUi, AgentPanelEvents } from './AgentPanel.ui'

export interface AgentPanelProps {
	agent: CodingAgent
	localHostId: string | null
	connection: AgentConnection | undefined
	isChecking: boolean
	probeError: string | null
	showInstallationAdvice: boolean
	onCheck: (path: string | null) => void
	onDismissInstallationAdvice: () => void
}

export function AgentPanel({
	agent,
	localHostId,
	connection,
	isChecking,
	probeError,
	showInstallationAdvice,
	onCheck,
	onDismissInstallationAdvice,
}: AgentPanelProps) {
	return (
		<Island
			component={AgentPanelUi}
			props={{ agent, localHostId, connection, isChecking, probeError, showInstallationAdvice }}
			islandKey={`agent-panel-${agent}`}
			onEmit={(event) =>
				AgentPanelEvents.match(event, {
					RequestedCheck: ({ path }) => onCheck(path),
					RequestedDismissInstallationAdvice: () => onDismissInstallationAdvice(),
				})
			}
		/>
	)
}
