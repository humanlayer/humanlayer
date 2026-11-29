import { and, eq, inArray, not } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

import {
	UPGRADE_AFFECTED_SESSION_STATUSES,
	type UpgradeAffectedSessionCount,
	type UpgradeAffectedSessionCountInput,
} from './useUpgradeAffectedSessionCount'

// `useUpgradeAffectedSessionCount(input)` as a Stream of its value; the Model field holds `opaque<UpgradeAffectedSessionCount>()`.
// Key the Subscription on the input's three fields (the hook's deps):
//   Subscription.make('upgrade-affected', [userId ?? null, localHostId ?? null, enabled], ([userId, localHostId, enabled]) =>
//     upgradeAffectedSessionCountStream({ userId, localHostId, enabled }).pipe(Stream.map(toMessage)))
export const upgradeAffectedSessionCountStream = ({
	userId,
	localHostId,
	enabled,
}: UpgradeAffectedSessionCountInput): Stream.Stream<UpgradeAffectedSessionCount> => {
	const queryEnabled = Boolean(enabled && userId && localHostId)
	return syncLiveQueryStream((q, { sessionsCollection }) => {
		if (!queryEnabled || !userId || !localHostId) {
			return undefined
		}

		return q
			.from({ sessions: sessionsCollection })
			.where(({ sessions }) =>
				and(
					not(eq(sessions.archived, true)),
					eq(sessions.resource_owner_user_id, userId),
					eq(sessions.host_id, localHostId),
					inArray(sessions.status, UPGRADE_AFFECTED_SESSION_STATUSES),
				),
			)
			.select(({ sessions }) => ({ id: sessions.id }))
	}).pipe(
		Stream.map((read) => {
			const affectedSessionIds = read.data?.map(({ id }) => id) ?? []
			return {
				affectedSessionCount: affectedSessionIds.length,
				affectedSessionIds,
				isLoading: queryEnabled && read.isLoading,
				isReady: queryEnabled && read.isReady,
				isError: queryEnabled && read.isError,
			}
		}),
	)
}
