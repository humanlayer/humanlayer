import type { HostProcessGroup } from '@humanlayer/db/tables/online-hosts'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { useId } from 'react'

import { HostTopProcesses as HostTopProcessesUi } from './HostTopProcesses.ui'

export function HostTopProcesses({
	groups,
	memTotalBytes,
}: {
	groups: readonly HostProcessGroup[]
	memTotalBytes: number
}) {
	const islandKey = useId()
	return <Island component={HostTopProcessesUi} props={{ groups, memTotalBytes }} islandKey={islandKey} />
}
