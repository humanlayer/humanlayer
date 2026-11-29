import { Island } from '@humanlayer/ui/effect-ui/Island'

import { HostReturningBadge as HostReturningBadgeUi } from './HostReturningBadge.ui'

type ReturningHostState = 'starting' | 'updating'

interface HostReturningBadgeProps {
	hostName?: string | null
	state: ReturningHostState
	className?: string
}

export function HostReturningBadge({ hostName, state, className }: HostReturningBadgeProps) {
	return <Island component={HostReturningBadgeUi} props={{ hostName, state, className }} />
}
