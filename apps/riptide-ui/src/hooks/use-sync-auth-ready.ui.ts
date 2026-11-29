import { AccessTokenUnavailableError } from '@humanlayer/sync'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { queryStream } from '@/effect-ui/query.ui'

const RETRY_BASE_MS = 250
const RETRY_CAP_MS = 2_000

// `useSyncAuthReady` as a Stream of its boolean: true once the access token can be read for this user and
// organization. Key the Subscription on the primitives:
//   Subscription.make('syncAuthReady', [userId, organizationId, isAuthLoading], ([userId, organizationId, isAuthLoading]) =>
//     syncAuthReadyStream({ userId, organizationId, isAuthLoading }).pipe(Stream.map(toMessage)))
// `getAccessToken` defaults to the bridged AuthKit one.
export const syncAuthReadyStream = ({
	userId,
	organizationId,
	isAuthLoading,
	getAccessToken = () => readBridge(AuthBridge).getAccessToken(),
}: {
	userId: string | null
	organizationId: string | null
	isAuthLoading: boolean
	getAccessToken?: () => Promise<string | null>
}): Stream.Stream<boolean> => {
	const enabled = !isAuthLoading && userId !== null && organizationId !== null
	return queryStream({
		queryKey: ['sync', 'auth-ready', userId, organizationId],
		queryFn: async () => {
			const token = await getAccessToken()
			if (!token) {
				throw new AccessTokenUnavailableError('Access token is not available yet')
			}
			return true
		},
		enabled,
		retry: true,
		retryDelay: (attempt) => Math.min(RETRY_BASE_MS * 2 ** attempt, RETRY_CAP_MS),
		staleTime: Infinity,
	}).pipe(
		Stream.map((query) => enabled && query.data === true),
		Stream.changes,
	)
}
