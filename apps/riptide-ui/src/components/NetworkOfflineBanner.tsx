import { Island } from '@humanlayer/ui/effect-ui/Island'

import { NetworkOfflineBanner as NetworkOfflineBannerUi } from './NetworkOfflineBanner.ui'

/**
 * Persistent banner displayed when the browser is offline.
 * Sync (both Electric and query-driven) is unavailable without a network
 * connection, so we surface this prominently above the app content.
 */
export function NetworkOfflineBanner() {
	return <Island component={NetworkOfflineBannerUi} props={{}} />
}
