import { Island } from '@humanlayer/ui/effect-ui/Island'
import { useId } from 'react'

import { WiredHostPressureBadge as WiredHostPressureBadgeUi } from './WiredHostPressureBadge.ui'

export function WiredHostPressureBadge({ hostId, hostName }: { hostId: string; hostName: string }) {
	const islandKey = useId()
	return <Island component={WiredHostPressureBadgeUi} props={{ hostId, hostName }} islandKey={islandKey} />
}
