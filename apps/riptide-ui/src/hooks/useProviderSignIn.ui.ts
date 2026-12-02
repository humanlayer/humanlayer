import { Stream } from 'effect'

import type {
	ProviderSignInHost,
	ProviderSignInProvider,
	ProviderSignInRequest,
} from '@/components/provider-sign-in/ProviderSignInCard.ui'
import type { ProviderLoginRow } from '@/services/coding-agent-auth'

import { providerLoginHostStream, providerLoginLatestStream } from './useProviderLogin.ui'

export function toProviderSignInRequest(
	row: ProviderLoginRow | undefined,
	host: ProviderSignInHost,
): ProviderSignInRequest | null {
	const requestIsStranded = row?.status === 'requested' && host.state !== 'ready'
	if (!row || requestIsStranded) return null
	return {
		id: row.id,
		status: row.status,
		url: row.url,
		userCode: row.user_code,
		submittedCode: row.submitted_code,
		error: row.error,
		accountLabel: row.account_label,
	}
}

export function isSignInActive(request: ProviderSignInRequest | null): boolean {
	return request?.status === 'requested' || request?.status === 'awaiting_approval'
}

// `useProviderSignIn(hostId, provider, onSignedIn)`, split by what it read and what it did.
//
// `host` and `request` as a Stream of one value. Key the Subscription on the host id and the provider:
//   Subscription.make('providerSignIn', [hostId, provider], ([hostId, provider]) =>
//     providerSignInStream(hostId, provider).pipe(Stream.map(toMessage)))
// Model fields: `opaque<ProviderSignInHost>()` (start from `{ state: 'offline' }`) and
// `opaque<ProviderSignInRequest | null>()` (start from `null`).
//
// The actions are `useProviderLogin.ui`'s, with no wrapper: `start()` is `startProviderLogin({ hostId, provider })`,
// `cancel(requestId)` is `cancelProviderLogin`, `submitCode(requestId, code)` is `submitProviderLoginCode`, and
// `isStarting` is the Model's (set it before running `startProviderLogin`, clear it when that Command finishes).
//
// `isSignInActive(request)` is the hook file's own: import it from `./useProviderSignIn.ui`.
export interface ProviderSignInRead {
	readonly host: ProviderSignInHost
	readonly request: ProviderSignInRequest | null
}

export const providerSignInStream = (
	hostId: string | null,
	provider: ProviderSignInProvider,
): Stream.Stream<ProviderSignInRead> =>
	Stream.zipLatestAll(providerLoginHostStream(hostId), providerLoginLatestStream(hostId)).pipe(
		Stream.map(
			([host, latest]): ProviderSignInRead => ({
				host,
				request: toProviderSignInRequest(latest.get(provider), host),
			}),
		),
		Stream.changesWith((left, right) => JSON.stringify(left) === JSON.stringify(right)),
	)

type RequestStatus = ProviderSignInRequest['status']

// The hook's `onSignedIn` effect: whether a change of the request's status (`request?.status ?? null`) is a sign-in
// that started while the Model was alive and has now succeeded. Call it in `update` with the Model's previous
// status and the new one, store the new one, and run `onSignedIn` when it returns true. Start the Model's previous
// status at `null`: a request already `succeeded` on the first read does not fire, as in React.
export const didSignIn = (previousStatus: RequestStatus | null, status: RequestStatus | null): boolean =>
	(previousStatus === 'requested' || previousStatus === 'awaiting_approval') && status === 'succeeded'
