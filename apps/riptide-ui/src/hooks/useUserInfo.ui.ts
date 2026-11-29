import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream } from '@/effect-ui/query.ui'

export interface UserInfoState {
	readonly dbOrganizationId: string | undefined
	readonly userId: string | undefined
	readonly commitTrackingEnabled: boolean
	readonly prTrackingEnabled: boolean
	readonly isLoading: boolean
}

// `useUserInfo()` as a Stream of its value; the Model field holds `opaque<UserInfoState>()`.
export const userInfoStream = (): Stream.Stream<UserInfoState> =>
	bridgeStream(AuthBridge).pipe(
		Stream.map((auth) => !!auth.organizationId),
		Stream.changes,
		Stream.switchMap((enabled) =>
			apiQueryStream(({ queryClient }) => ({
				...queryClient.auth.user.info.queryOptions({}),
				staleTime: Number.POSITIVE_INFINITY,
				enabled,
			})),
		),
		Stream.map((query) => ({
			dbOrganizationId: query.data?.organizationId,
			userId: query.data?.userId,
			commitTrackingEnabled: query.data?.commitTrackingEnabled ?? false,
			prTrackingEnabled: query.data?.prTrackingEnabled ?? false,
			isLoading: query.isLoading,
		})),
	)
