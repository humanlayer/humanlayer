import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { SessionsRouteTab, SessionsRouteTo } from '@/components/sessions-page/sessionsRoute'

import { WiredMobileTasksListPage as WiredMobileTasksListPageUi } from './WiredMobileTasksListPage.ui'

/**
 * Wired mobile tasks list page.
 * Two tabs synced to the same `tab` search param the desktop sessions page uses:
 *   My Tasks — same ownership filter as the desktop tasks tab
 *   Shared Tasks — teammates' tasks, same filter as the desktop shared tasks tab
 */
export function WiredMobileTasksListPage({ tab, routeTo }: { tab: SessionsRouteTab; routeTo: SessionsRouteTo }) {
	return <Island component={WiredMobileTasksListPageUi} props={{ tab, routeTo }} />
}
