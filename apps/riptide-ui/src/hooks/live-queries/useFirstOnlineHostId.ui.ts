import { and, eq } from '@tanstack/db'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { isAttachedSessionsOnly } from '@/lib/daemon-version'

// `useFirstOnlineHostId` as a live-query Stream (Model field: `opaque<LiveQueryRead<...>>()`, initial
// `noLiveQueryRead()`); read the id with `firstOnlineHostIdOf(read.data)`. `userId` is `useAuth().user?.id ?? null`:
//   Subscription.make('onlineHosts', [userId], ([userId]) =>
//     onlineHostsStream(userId).pipe(Stream.map((read) => Message.ChangedHosts({ read }))))
export const onlineHostsStream = (userId: string | null) =>
	syncLiveQueryStream((q, { onlineHostsCollection }) => {
		if (!userId) {
			return undefined
		}
		return q
			.from({ hosts: onlineHostsCollection })
			.where(({ hosts }) => and(eq(hosts.user_id, userId), eq(hosts.status, 'online')))
			.orderBy(({ hosts }) => hosts.host_id, 'asc')
	})

// First online host id (alphabetical) that can start work — used for directory autocomplete.
export const firstOnlineHostIdOf = (
	hosts: ReadonlyArray<Parameters<typeof isAttachedSessionsOnly>[0] & { readonly host_id: string }> | undefined,
): string | null => hosts?.find((host) => !isAttachedSessionsOnly(host))?.host_id ?? null
