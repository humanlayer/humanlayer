import type { CodingAgent } from '@humanlayer/schemas/coding-agent'
import { type ClaudeUsageLimits, usageLimitsForAgent } from '@humanlayer/schemas/zod/host/usage-limits'
import { and, eq } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

interface HostRegistrationIdentity {
	hostId: string
	organizationId: string
	userId: string
}

// `useHostUsageLimits(identity, codingAgent)` as a Stream of its result. Key the Subscription on the primitives:
//   Subscription.make('hostUsageLimits', [hostId, organizationId, userId, codingAgent], ([hostId, organizationId, userId, codingAgent]) =>
//     hostUsageLimitsStream({ hostId, organizationId, userId }, codingAgent).pipe(Stream.map(toMessage)))
export const hostUsageLimitsStream = (
	identity: HostRegistrationIdentity | undefined | null,
	codingAgent: CodingAgent | null | undefined,
): Stream.Stream<ClaudeUsageLimits | null> => {
	const hostId = identity?.hostId
	const organizationId = identity?.organizationId
	const userId = identity?.userId

	return syncLiveQueryStream((q, { onlineHostsCollection }) => {
		if (!hostId || !organizationId || !userId) {
			return undefined
		}
		return q
			.from({ hosts: onlineHostsCollection })
			.select(({ hosts }) => ({ coding_agent_usage_limits: hosts.coding_agent_usage_limits }))
			.where(({ hosts }) =>
				and(eq(hosts.host_id, hostId), eq(hosts.organization_id, organizationId), eq(hosts.user_id, userId)),
			)
	}).pipe(Stream.map((result) => usageLimitsForAgent(codingAgent, result.data?.[0]?.coding_agent_usage_limits)))
}
