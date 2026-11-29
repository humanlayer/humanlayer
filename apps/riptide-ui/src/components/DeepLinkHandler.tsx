import { Island } from '@humanlayer/ui/effect-ui/Island'

import { DeepLinkHandler as DeepLinkHandlerUi, DeepLinkHandlerEvents } from './DeepLinkHandler.ui'
import { useHorizontalTabs } from './horizontal-tabs/HorizontalTabsProvider'

/**
 * Self-contained component that handles desktop deep links.
 * Renders nothing - just sets up the deep link listener.
 */
export function DeepLinkHandler() {
	const { isAvailable: areHorizontalTabsAvailable, openIncomingDestination } = useHorizontalTabs()

	return (
		<Island
			component={DeepLinkHandlerUi}
			props={{ areHorizontalTabsAvailable }}
			onEmit={(event) =>
				DeepLinkHandlerEvents.match(event, {
					RequestedOpenIncomingDestination: ({ href }) => openIncomingDestination(href),
				})
			}
		/>
	)
}
