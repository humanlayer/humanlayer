import { Island } from '@humanlayer/ui/effect-ui/Island'
import { useId } from 'react'

import { HostActiveSessions as HostActiveSessionsUi } from './HostActiveSessions.ui'

export interface HostActiveSession {
	id: string
	title: string
}

export function HostActiveSessions({
	sessionCount,
	sessions,
}: {
	sessionCount: number
	/** Absent when the daemon does not report which sessions it runs. */
	sessions: readonly HostActiveSession[] | undefined
}) {
	const islandKey = useId()
	return <Island component={HostActiveSessionsUi} props={{ sessionCount, sessions }} islandKey={islandKey} />
}
