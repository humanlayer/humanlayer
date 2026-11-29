import { Island } from '@humanlayer/ui/effect-ui/Island'

import { MinimalistTryBanner as MinimalistTryBannerUi } from './MinimalistTryBanner.ui'

/** Invites you to try the minimalist interface beta from the standard one, until you dismiss it. */
export function MinimalistTryBanner() {
	return <Island component={MinimalistTryBannerUi} props={{}} />
}
