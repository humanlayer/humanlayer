import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Predicate } from 'effect'

import type { ProviderSignInProvider } from '@/components/provider-sign-in/ProviderSignInCard'

import { WiredProviderSignInCells as WiredProviderSignInCellsUi } from './WiredProviderSignInCells.ui'

const isSignedIn = Predicate.isTagged('SignedIn')

/** Terminal fallback stays visible unless the agent already works on the host. */
export function WiredProviderSignInCells({
	hostId,
	provider,
	isColocated = false,
	onSignedIn,
}: {
	hostId: string
	provider: ProviderSignInProvider
	isColocated?: boolean
	onSignedIn?: () => void
}) {
	return (
		<Island
			component={WiredProviderSignInCellsUi}
			props={{ hostId, provider, isColocated }}
			onEmit={(event) => {
				if (isSignedIn(event)) {
					onSignedIn?.()
				}
			}}
			islandKey={`provider-sign-in-cells-${hostId}-${provider}`}
		/>
	)
}
