import { Island } from '@humanlayer/ui/effect-ui/Island'

import { ConversationCodeBlockAccentShellDemo as ConversationCodeBlockAccentShellDemoUi } from './ConversationCodeBlockAccentShellDemo.ui'

export type CodeBlockAccentScenario = 'single-event' | 'mock-stream' | 'typescript-code'

interface ConversationCodeBlockAccentShellDemoProps {
	scenario?: CodeBlockAccentScenario
}

export function ConversationCodeBlockAccentShellDemo({
	scenario = 'single-event',
}: ConversationCodeBlockAccentShellDemoProps) {
	return <Island component={ConversationCodeBlockAccentShellDemoUi} props={{ scenario }} />
}
