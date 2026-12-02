import type { ProviderLoginProvider } from '@humanlayer/db/tables/provider-login-requests'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { eq } from '@tanstack/db'
import { Data, Effect, Stream } from 'effect'
import { toast } from 'sonner'

import type { ProviderSignInHost } from '@/components/provider-sign-in/ProviderSignInCard.ui'
import { SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { readApi } from '@/effect-ui/query.ui'
import { type DaemonCapabilityFields, daemonSupports } from '@/lib/daemon-version'
import { latestProviderLogins } from '@/services/coding-agent-auth'

export function hostReadiness(
	host: (DaemonCapabilityFields & { status: 'online' | 'offline' }) | undefined,
): ProviderSignInHost {
	if (!host || host.status !== 'online') return { state: 'offline' }
	if (host.daemon_version && daemonSupports(host, 'providerLogin') === 'unsupported') {
		return { state: 'outdated', daemonVersion: host.daemon_version }
	}
	return { state: 'ready' }
}

// `useProviderLogin(hostId)`, split by what it read. Key the Subscriptions on the host id:
//   Subscription.make('providerHost', [hostId], ([hostId]) => providerLoginHostStream(hostId).pipe(Stream.map(toMessage)))
//   Subscription.make('providerLogins', [hostId], ([hostId]) => providerLoginLatestStream(hostId).pipe(Stream.map(toMessage)))
// `isStarting` is the Model's: set it before running `startProviderLogin` and clear it when that Command finishes.

// `host`: whether the host can sign in (schema: `opaque<ProviderSignInHost>()`).
export const providerLoginHostStream = (hostId: string | null): Stream.Stream<ProviderSignInHost> =>
	syncLiveQueryStream((q, { onlineHostsCollection }) => {
		if (!hostId) {
			return undefined
		}
		return q
			.from({ hosts: onlineHostsCollection })
			.where(({ hosts }) => eq(hosts.host_id, hostId))
			.select(({ hosts }) => ({
				status: hosts.status,
				daemon_version: hosts.daemon_version,
				distribution: hosts.distribution,
				capabilities: hosts.capabilities,
			}))
	}).pipe(
		Stream.map((read) => hostReadiness(read.data?.[0])),
		Stream.changesWith((left, right) => JSON.stringify(left) === JSON.stringify(right)),
	)

// `latest`: the newest sign-in request per provider (schema: `opaque<ReturnType<typeof latestProviderLogins>>()`).
export const providerLoginLatestStream = (hostId: string | null) =>
	syncLiveQueryStream((q, { providerLoginRequestsCollection }) => {
		if (!hostId) {
			return undefined
		}
		return q
			.from({ requests: providerLoginRequestsCollection })
			.where(({ requests }) => eq(requests.host_id, hostId))
	}).pipe(Stream.map((read) => latestProviderLogins(read.data ?? [], hostId)))

class ProviderLoginRequestRejected extends Data.TaggedError('ProviderLoginRequestRejected')<{
	readonly message: string
}> {}

// Keep the rejection's own message: `Effect.tryPromise` alone would wrap it and lose it.
const rejection = <A>(run: () => Promise<A>) =>
	Effect.tryPromise({
		try: run,
		catch: (error) =>
			new ProviderLoginRequestRejected({ message: error instanceof Error ? error.message : String(error) }),
	})

// The write path reconciles via Electric (confirmTx), not a react-query cache, so there is nothing to invalidate.
const confirm = (transactionId: string | number) =>
	rejection(() => {
		const internal = readBridge(SyncInternalBridge)
		if (internal === null) {
			throw new Error('useSyncInternal must be used within a SyncProvider')
		}
		return internal.confirmTx.providerLoginRequests(transactionId)
	})

const failed = (title: string) => (error: ProviderLoginRequestRejected) =>
	Effect.sync(() => {
		toast.error(title, { description: error.message })
	})

// `start(provider)`: a Command body that never fails; an error is toasted as the hook did.
export const startProviderLogin = (input: {
	readonly hostId: string | null
	readonly provider: ProviderLoginProvider
}): Effect.Effect<void> => {
	const { hostId, provider } = input
	if (!hostId) {
		return Effect.void
	}
	return rejection(() => readApi().client.providerLogin.create({ hostId, provider })).pipe(
		Effect.flatMap((result) => confirm(result.transactionId)),
		Effect.catch(failed('Could not start the sign-in')),
	)
}

// `cancel(requestId)`.
export const cancelProviderLogin = (requestId: string): Effect.Effect<void> =>
	rejection(() => readApi().client.providerLogin.cancel({ requestId })).pipe(
		Effect.flatMap((result) => confirm(result.transactionId)),
		Effect.catch(failed('Could not cancel the sign-in')),
	)

// `submitCode(requestId, code)`.
export const submitProviderLoginCode = (requestId: string, code: string): Effect.Effect<void> =>
	rejection(() => readApi().client.providerLogin.submitCode({ requestId, code })).pipe(
		Effect.flatMap((result) => confirm(result.transactionId)),
		Effect.catch(failed('Could not send the code')),
	)
