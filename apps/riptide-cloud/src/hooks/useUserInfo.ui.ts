import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream } from '@/effect-ui/query.ui'

export interface UserInfoState {
	// The database organization UUID: the WorkOS `organizationId` is not one.
	readonly dbOrganizationId: string | undefined
	readonly userId: string | undefined
	// True when the org's billing entitles it to Advanced Metrics: gates the collection toggles and the audience switch.
	readonly advancedMetricsAvailable: boolean
	// True when this viewer may open the page: entitlement plus audience, computed by the server.
	readonly advancedMetricsVisible: boolean
	readonly commitTrackingEnabled: boolean
	readonly prTrackingEnabled: boolean
	readonly isLoading: boolean
}

// `useUserInfo()` as a Stream of its value; the Model field holds `opaque<UserInfoState>()`.
//   Subscription.make('user-info', userInfoStream().pipe(Stream.map(ChangedUserInfo)))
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
			advancedMetricsAvailable: query.data?.advancedMetricsAvailable ?? false,
			advancedMetricsVisible: query.data?.advancedMetricsVisible ?? false,
			commitTrackingEnabled: query.data?.commitTrackingEnabled ?? false,
			prTrackingEnabled: query.data?.prTrackingEnabled ?? false,
			isLoading: query.isLoading,
		})),
	)
