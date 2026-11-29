import type { Session } from '@humanlayer/db/tables/sessions'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import {
	ReadOnlyNotice as ReadOnlyNoticePort,
	SessionNotice as SessionNoticePort,
	SessionNoticeEvents,
} from '@/minimalist/components/SessionNotice.ui'
import type { HostView } from '@/minimalist/lib/data'
import { useUi } from '@/minimalist/lib/ui-state'

/**
 * Why the agent isn't working, in one block above the composer: the host is
 * gone, the usage limit hit, or the session stopped short and what restarts it.
 */
export function SessionNotice({
	session,
	host,
	taskId,
}: {
	session: Session
	host: HostView | null
	taskId: string | null
}) {
	const { showToast } = useUi()
	return (
		<Island
			component={SessionNoticePort}
			props={{ session, host, taskId }}
			onEmit={(event) => SessionNoticeEvents.match(event, { RequestedToast: ({ text }) => showToast(text) })}
		/>
	)
}

/** Stands in for the composer in someone else's session: who can prompt, whether the agent waits on them, and how to get a turn. */
export function ReadOnlyNotice({ session, waiting }: { session: Session; waiting: boolean }) {
	return <Island component={ReadOnlyNoticePort} props={{ session, waiting }} />
}
