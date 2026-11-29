import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { ProviderSignInProvider } from '@/components/provider-sign-in/ProviderSignInCard'

import { WiredHostAgentSignInRow as WiredHostAgentSignInRowUi } from './WiredHostAgentSignInRow.ui'

export function WiredHostAgentSignInRow({ hostId, provider }: { hostId: string; provider: ProviderSignInProvider }) {
	return (
		<Island
			component={WiredHostAgentSignInRowUi}
			props={{ hostId, provider }}
			islandKey={`host-agent-sign-in-row-${hostId}-${provider}`}
		/>
	)
}
