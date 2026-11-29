import type { AgentEventGroup, ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import { SessionDetailApprovalDemo as SessionDetailApprovalDemoUi } from './session-detail-approval-demo.ui'

interface SessionDetailApprovalDemoProps {
	events: ConversationEvent[]
	agentGroups?: Map<string, AgentEventGroup>
	workingDir?: string
	sessionStatus?: string
}

export function SessionDetailApprovalDemo(props: SessionDetailApprovalDemoProps) {
	return <Island component={SessionDetailApprovalDemoUi} props={props} />
}
