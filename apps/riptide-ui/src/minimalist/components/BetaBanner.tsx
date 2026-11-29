import { Island } from '@humanlayer/ui/effect-ui/Island'

import { BetaBanner as BetaBannerUi } from './BetaBanner.ui'

/** Tells you this interface is a beta and how to get the standard one back, until you dismiss it. */
export function BetaBanner() {
	return <Island component={BetaBannerUi} props={{}} />
}
