import { Effect } from 'effect'

import type { HorizontalTabNotificationDestination } from '@/components/horizontal-tabs/horizontalTabNotificationDestination'
import { navigate } from '@/effect-ui/router.ui'

// `useNotificationDestinationNavigation()` as a decision and a Command body. Where the horizontal tabs are available
// (`h.reads.tabs.isAvailable` from `HorizontalTabsProvider`), the destination opens in a tab: send
// `HorizontalTabsProviderMessage.RequestedOpenNotificationDestination({ destination })` to the provider. Otherwise run
// `navigateToNotificationDestination(destination)`.
// The route the destination falls back to when there are no horizontal tabs.
export const navigateToNotificationDestination = (
	destination: HorizontalTabNotificationDestination,
): Effect.Effect<void> => {
	if (destination.kind === 'session') {
		return navigate({ to: '/sessions/$sessionId', params: { sessionId: destination.sessionId } })
	}

	return navigate({
		to: '/tasks/$taskId',
		params: { taskId: destination.taskId },
		search: { focus: 'workspace' },
	})
}
