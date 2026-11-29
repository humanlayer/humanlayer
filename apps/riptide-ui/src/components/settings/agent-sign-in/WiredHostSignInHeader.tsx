import { Island } from '@humanlayer/ui/effect-ui/Island'

import { WiredHostSignInHeader as WiredHostSignInHeaderUi } from './WiredHostSignInHeader.ui'

export function WiredHostSignInHeader({
	hostId,
	hostName,
	online,
}: {
	hostId: string
	hostName: string | null
	online: boolean
}) {
	return (
		<Island
			component={WiredHostSignInHeaderUi}
			props={{ hostId, hostName, online }}
			islandKey={`host-sign-in-header-${hostId}`}
		/>
	)
}
