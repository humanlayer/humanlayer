import { Island } from '@humanlayer/ui/effect-ui/Island'

import { WiredMobileTaskDetailPage as WiredMobileTaskDetailPageUi } from './WiredMobileTaskDetailPage.ui'

interface WiredMobileTaskDetailPageProps {
	taskId: string
}

/**
 * Wired mobile task detail page.
 * Fetches task name and sessions from TanStack DB and wires all navigation and actions.
 */
export function WiredMobileTaskDetailPage({ taskId }: WiredMobileTaskDetailPageProps) {
	return <Island component={WiredMobileTaskDetailPageUi} props={{ taskId }} />
}
