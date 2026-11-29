import type { HostModelCatalog } from '@humanlayer/schemas/zod/model-catalog'
import { and, eq, isNull, not } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { createModelRegistry, type ModelRegistry } from '@/lib/model-registry'

// The registry is rebuilt only when the catalog changes by identity, as the hooks' `useMemo` did.
const registryOf = (catalogs: Stream.Stream<HostModelCatalog | null>): Stream.Stream<ModelRegistry> =>
	catalogs.pipe(
		Stream.changesWith((left, right) => Object.is(left, right)),
		Stream.map((catalog) => createModelRegistry(catalog)),
	)

const hostModelCatalogStream = (hostId: string | null | undefined): Stream.Stream<HostModelCatalog | null> =>
	syncLiveQueryStream((q, { onlineHostsCollection }) =>
		hostId
			? q
					.from({ hosts: onlineHostsCollection })
					.where(({ hosts }) => eq(hosts.host_id, hostId))
					.select(({ hosts }) => ({ supported_models: hosts.supported_models }))
			: undefined,
	).pipe(Stream.map((read) => read.data?.find((row) => row.supported_models != null)?.supported_models ?? null))

// `useHostModelRegistry(hostId)` as a Stream: the models the daemon on `hostId` can run. Answers from the bundled
// tables until the host row syncs, for a daemon that predates the probe, and for a host whose first probe has not finished.
//   Subscription.make('hostModelRegistry', [hostId], ([hostId]) => hostModelRegistryStream(hostId).pipe(Stream.map(toMessage)))
export const hostModelRegistryStream = (hostId: string | null | undefined): Stream.Stream<ModelRegistry> =>
	registryOf(hostModelCatalogStream(hostId))

// `useSessionModelRegistry(sessionId)` as a Stream: the registry of the session's host, looked up through the session row.
export const sessionModelRegistryStream = (sessionId: string | null | undefined): Stream.Stream<ModelRegistry> =>
	syncLiveQueryStream((q, { sessionsCollection }) =>
		sessionId
			? q
					.from({ sessions: sessionsCollection })
					.where(({ sessions }) => eq(sessions.id, sessionId))
					.select(({ sessions }) => ({ host_id: sessions.host_id }))
			: undefined,
	).pipe(
		Stream.map((read) => read.data?.[0]?.host_id ?? null),
		Stream.changes,
		Stream.switchMap((hostId) => hostModelRegistryStream(hostId)),
	)

// `useAnyHostModelRegistry()` as a Stream: a registry for surfaces with no host in scope, such as the settings page:
// the most recently seen online host that has reported a catalog.
export const anyHostModelRegistryStream = (): Stream.Stream<ModelRegistry> =>
	registryOf(
		syncLiveQueryStream((q, { onlineHostsCollection }) =>
			q
				.from({ hosts: onlineHostsCollection })
				.where(({ hosts }) => and(eq(hosts.status, 'online'), not(isNull(hosts.supported_models))))
				.orderBy(({ hosts }) => hosts.last_seen, 'desc')
				.limit(1)
				.select(({ hosts }) => ({ supported_models: hosts.supported_models })),
		).pipe(Stream.map((read) => read.data?.[0]?.supported_models ?? null)),
	)
