import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'

import { AgentSettingsRoute as AgentSettingsRouteUi } from './agent.ui'

export const Route = createFileRoute('/settings/agent')({
	component: AgentSettingsRoute,
})

function AgentSettingsRoute() {
	return <Island component={AgentSettingsRouteUi} props={{}} />
}
