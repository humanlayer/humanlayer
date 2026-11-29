import { Island } from '@humanlayer/ui/effect-ui/Island'
import { useId } from 'react'

import { HostActiveSessionsWired as HostActiveSessionsWiredUi } from './HostActiveSessionsWired.ui'

export function HostActiveSessionsWired({
	sessionCount,
	activeSessionIds,
}: {
	sessionCount: number
	activeSessionIds: readonly string[] | undefined
}) {
	const islandKey = useId()
	return (
		<Island
			component={HostActiveSessionsWiredUi}
			props={{ sessionCount, activeSessionIds }}
			islandKey={islandKey}
		/>
	)
}
