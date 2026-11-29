import type { ProviderLoginProvider } from '@humanlayer/db/tables/provider-login-requests'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { eq } from '@tanstack/db'
import { Stream } from 'effect'

import { SyncBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import {
	type AgentAuthHost,
	type AgentAuthState,
	createCodingAgentAuthService,
	resolveAgentAuth,
} from '@/services/coding-agent-auth'

import { useAgentConnectionsStore } from './stores/agentConnectionsStore'

export interface CodingAgentAuth {
	readonly state: AgentAuthState
	readonly isSignedIn: boolean
}

// `useCodingAgentAuthService()`: the action-time reader, built over the sync collection and the connections store now.
export const codingAgentAuthService = () =>
	createCodingAgentAuthService({
		requests: () => {
			const sync = readBridge(SyncBridge)
			if (sync === null) {
				throw new Error('codingAgentAuthService must be used within a SyncProvider')
			}
			return sync.providerLoginRequestsCollection.toArray
		},
		connections: () => useAgentConnectionsStore.getState().agentConnections,
	})

// `useCodingAgentAuth(host, provider)` as a Stream of its value. Key the Subscription on the host's id and
// `isColocated` and on the provider:
//   Subscription.make('agentAuth', [hostId, isColocated, provider], ([hostId, isColocated, provider]) =>
//     codingAgentAuthStream(hostId === null ? null : { id: hostId, isColocated }, provider).pipe(Stream.map(toMessage)))
export const codingAgentAuthStream = (
	host: AgentAuthHost | null,
	provider: ProviderLoginProvider,
): Stream.Stream<CodingAgentAuth> => {
	const hostId = host?.id ?? null
	const rows = syncLiveQueryStream((q, sync) => {
		if (!hostId) {
			return undefined
		}
		return q
			.from({ requests: sync.providerLoginRequestsCollection })
			.where(({ requests }) => eq(requests.host_id, hostId))
	})
	const connections = zustandStream(useAgentConnectionsStore, (state) => state.agentConnections)
	return Stream.zipLatestAll(rows, connections).pipe(
		Stream.map(([read, agentConnections]): CodingAgentAuth => {
			const state = host ? resolveAgentAuth(host, provider, read.data ?? [], agentConnections) : 'unknown'
			return { state, isSignedIn: state !== 'unknown' }
		}),
		Stream.changesWith((left, right) => left.state === right.state),
	)
}
