import type { AgentEventGroup, ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import { ConversationStreamShellDemo as ConversationStreamShellDemoUi } from './ConversationStreamShellDemo.ui'

interface ConversationStreamShellDemoProps {
	events: ConversationEvent[]
	agentGroups?: Map<string, AgentEventGroup>
	workingDir?: string
}

export function ConversationStreamShellDemo({ events, agentGroups, workingDir }: ConversationStreamShellDemoProps) {
	return <Island component={ConversationStreamShellDemoUi} props={{ events, agentGroups, workingDir }} />
}
