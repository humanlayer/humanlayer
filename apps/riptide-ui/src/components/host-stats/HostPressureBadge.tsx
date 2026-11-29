import { Island } from '@humanlayer/ui/effect-ui/Island'
import { useId } from 'react'

import type { HostPressure } from '@/lib/host-stats'

import { HostPressureBadge as HostPressureBadgeUi } from './HostPressureBadge.ui'

export function HostPressureBadge({
	hostName,
	pressure,
	open,
}: {
	hostName: string
	pressure: HostPressure
	open?: boolean
}) {
	const islandKey = useId()
	return <Island component={HostPressureBadgeUi} props={{ hostName, pressure, open }} islandKey={islandKey} />
}
