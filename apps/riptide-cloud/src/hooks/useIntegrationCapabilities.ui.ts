import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { QueryObserver } from '@tanstack/query-core'
import { Stream } from 'effect'

import type { RiptideApi } from '@/api/client'
import { ApiBridge, AuthBridge, QueryClientBridge } from '@/effect-ui/bridge-keys'
import { queryStream } from '@/effect-ui/query.ui'
import { type CapabilitiesState, capabilitiesStateFromQuery } from '@/lib/integration-capabilities'

// What this deployment supports. The server fixes these answers at startup, so the query is fetched once and kept for
// the session: it never goes stale, is never collected, and does not retry, since a failure falls back to the
// behavior from before capabilities existed.
const capabilitiesOptions = (api: RiptideApi, enabled: boolean) =>
	api.queryClient.integrations.getCapabilities.queryOptions({
		input: {},
		enabled,
		staleTime: Number.POSITIVE_INFINITY,
		gcTime: Number.POSITIVE_INFINITY,
		retry: false,
	})

const sameState = (left: CapabilitiesState, right: CapabilitiesState) =>
	left.status === right.status &&
	(left.status !== 'known' || (right.status === 'known' && left.capabilities === right.capabilities))

// `useIntegrationCapabilities({ enabled })` as a Stream of its state. Start the Model field at
// `initialIntegrationCapabilities(enabled)`: what the hook's first render read from the query cache.
//   Subscription.make('capabilities', [enabled], ([enabled]) =>
//     integrationCapabilitiesStream(enabled).pipe(Stream.map((capabilities) => Message.ChangedCapabilities({ capabilities }))))
export const integrationCapabilitiesStream = (enabled = true): Stream.Stream<CapabilitiesState> =>
	bridgeStream(AuthBridge).pipe(
		Stream.map(({ organizationId }) => Boolean(organizationId)),
		Stream.changes,
		Stream.switchMap((hasOrganization) =>
			bridgeStream(ApiBridge).pipe(
				Stream.switchMap((api) => queryStream(capabilitiesOptions(api, enabled && hasOrganization))),
			),
		),
		Stream.map(capabilitiesStateFromQuery),
		Stream.changesWith(sameState),
	)

// The state `useQuery` returned on its first render: a cached answer when this session already has one.
export const initialIntegrationCapabilities = (enabled = true): CapabilitiesState => {
	if (!hasBridge(ApiBridge) || !hasBridge(QueryClientBridge) || !hasBridge(AuthBridge)) {
		return { status: 'checking' }
	}
	const options = capabilitiesOptions(
		readBridge(ApiBridge),
		enabled && Boolean(readBridge(AuthBridge).organizationId),
	)
	return capabilitiesStateFromQuery(new QueryObserver(readBridge(QueryClientBridge), options).getCurrentResult())
}
