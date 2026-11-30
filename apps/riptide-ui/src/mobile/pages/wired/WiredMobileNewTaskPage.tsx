import { getModelOptionsForAgentProvider } from '@humanlayer/ui/constants/models'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { NewTaskFormV2WiredProps } from '@/components/NewTaskFormV2'
import type { AgentType, ProviderType } from '@/hooks/stores/settingsStore'

import { WiredMobileNewTaskPage as WiredMobileNewTaskPageUi } from './WiredMobileNewTaskPage.ui'

// eslint-disable-next-line react-refresh/only-export-components, react-doctor/only-export-components
export function getMobileNewTaskModelOptions(codingAgent: AgentType, provider: ProviderType) {
	return getModelOptionsForAgentProvider({ agent: codingAgent, provider })
}

// The page is WiredMobileNewTaskPage.ui.ts; this file hosts it in the React tree.
export function WiredMobileNewTaskPage(props: NewTaskFormV2WiredProps) {
	return <Island component={WiredMobileNewTaskPageUi} props={props} islandKey="wired-mobile-new-task-page" />
}
