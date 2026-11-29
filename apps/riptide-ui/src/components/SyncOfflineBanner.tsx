import { Island } from '@humanlayer/ui/effect-ui/Island'

import { SyncOfflineBanner as SyncOfflineBannerUi } from './SyncOfflineBanner.ui'

/**
 * Persistent banner displayed when any sync collection is fully offline —
 * meaning both Electric SQL and query-driven sync are failing simultaneously.
 *
 * "View diagnostics" navigates to the Sync settings route.
 */
export function SyncOfflineBanner() {
	return <Island component={SyncOfflineBannerUi} props={{}} />
}
