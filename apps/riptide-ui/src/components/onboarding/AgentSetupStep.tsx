import { Island } from '@humanlayer/ui/effect-ui/Island'

import { AgentSetupStep as AgentSetupStepUi, AgentSetupStepEvents } from './AgentSetupStep.ui'

interface AgentSetupStepProps {
	open: boolean
	onToggle: () => void
	onAgentReady: () => void
}

export function AgentSetupStep({ open, onToggle, onAgentReady }: AgentSetupStepProps) {
	return (
		<Island
			component={AgentSetupStepUi}
			props={{ open }}
			islandKey="agent-setup-step"
			onEmit={(event) =>
				AgentSetupStepEvents.match(event, {
					RequestedToggle: () => onToggle(),
					FoundReadyAgent: () => onAgentReady(),
				})
			}
		/>
	)
}
