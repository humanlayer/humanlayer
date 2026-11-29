import { and, eq } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

interface HostRegistrationIdentity {
	hostId: string
	organizationId: string
	userId: string
}

export interface HostOnline {
	isOnline: boolean
	isLoading: boolean
}

// `useIsHostOnline(identity)` as a Stream of its result. Key the Subscription on the primitives:
//   Subscription.make('isHostOnline', [hostId, organizationId, userId], ([hostId, organizationId, userId]) =>
//     isHostOnlineStream({ hostId, organizationId, userId }).pipe(Stream.map(toMessage)))
export const isHostOnlineStream = (
	identity: HostRegistrationIdentity | undefined | null,
): Stream.Stream<HostOnline> => {
	const hostId = identity?.hostId
	const organizationId = identity?.organizationId
	const userId = identity?.userId

	return syncLiveQueryStream((q, { onlineHostsCollection }) => {
		if (!hostId || !organizationId || !userId) {
			return undefined
		}
		return q
			.from({ hosts: onlineHostsCollection })
			.select(({ hosts }) => ({
				status: hosts.status,
			}))
			.where(({ hosts }) =>
				and(eq(hosts.host_id, hostId), eq(hosts.organization_id, organizationId), eq(hosts.user_id, userId)),
			)
	}).pipe(
		Stream.map((result): HostOnline => {
			if (!hostId || !organizationId || !userId) {
				return { isOnline: true, isLoading: false }
			}
			return { isOnline: result.data?.[0]?.status === 'online', isLoading: !result.isReady }
		}),
		Stream.changesWith((left, right) => left.isOnline === right.isOnline && left.isLoading === right.isLoading),
	)
}
