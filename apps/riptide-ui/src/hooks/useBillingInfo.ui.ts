import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream, mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'

type Api = ReturnType<typeof readApi>['queryClient']

type VariablesOf<O extends { readonly mutationFn?: ((variables: never, context: never) => unknown) | undefined }> =
	Parameters<NonNullable<O['mutationFn']>>[0]

// `useBillingInfo()`, split by what it read:
//
// - The auth data: `billingAdminStream()` gives `{ isOrgAdmin, isUserInfoLoading }`, compared by value.
// - The query: `billingInfoStream(enabled)`, a Stream of the query result (schema: `opaque<QueryObserverResult<...>>()`),
//   declared with `enabled` as the hook's `options.enabled && isOrgAdmin`:
//     Subscription.make('billing-info', [enabled && isOrgAdmin], ([enabled]) => billingInfoStream(enabled).pipe(Stream.map(...)))
// - The mutations: the Effects below, for Command bodies. Those the hook gave an `onSuccess` refresh the billing info.
export interface BillingAdmin {
	readonly isOrgAdmin: boolean
	readonly isUserInfoLoading: boolean
}

export const billingAdminStream = (): Stream.Stream<BillingAdmin> =>
	bridgeStream(AuthBridge).pipe(
		Stream.map(({ roles, isLoading }) => ({
			isOrgAdmin: roles?.includes('admin') || false,
			isUserInfoLoading: isLoading,
		})),
		Stream.changesWith(
			(left, right) => left.isOrgAdmin === right.isOrgAdmin && left.isUserInfoLoading === right.isUserInfoLoading,
		),
	)

export const billingInfoStream = (enabled: boolean) =>
	apiQueryStream((api) =>
		api.queryClient.auth.admin.billing.info.queryOptions({
			input: {},
			enabled,
			refetchInterval: 60_000,
			retry: false,
		}),
	)

const refreshBillingInfo = async (api: Api) => {
	await readQueryClient().invalidateQueries({ queryKey: api.auth.admin.billing.info.key() })
}

const createCheckoutSessionOptions = (api: Api) => api.billing.createCheckoutSession.mutationOptions({})
const createPortalSessionOptions = (api: Api) => api.billing.createPortalSession.mutationOptions({})
const startUpgradeOptions = (api: Api) => api.billing.startUpgrade.mutationOptions({})
const downgradeToStarterOptions = (api: Api) =>
	api.billing.downgradeToStarter.mutationOptions({ onSuccess: () => refreshBillingInfo(api) })
const syncCheckoutSessionOptions = (api: Api) =>
	api.billing.syncCheckoutSession.mutationOptions({ onSuccess: () => refreshBillingInfo(api) })
const resyncSeatsOptions = (api: Api) =>
	api.billing.resyncSeats.mutationOptions({ onSuccess: () => refreshBillingInfo(api) })
const applyPromotionCodeOptions = (api: Api) =>
	api.billing.applyPromotionCode.mutationOptions({ onSuccess: () => refreshBillingInfo(api) })

export const createCheckoutSession = (variables: VariablesOf<ReturnType<typeof createCheckoutSessionOptions>>) =>
	Effect.suspend(() => mutate(createCheckoutSessionOptions(readApi().queryClient), variables))

export const createPortalSession = (variables: VariablesOf<ReturnType<typeof createPortalSessionOptions>>) =>
	Effect.suspend(() => mutate(createPortalSessionOptions(readApi().queryClient), variables))

export const startUpgrade = (variables: VariablesOf<ReturnType<typeof startUpgradeOptions>>) =>
	Effect.suspend(() => mutate(startUpgradeOptions(readApi().queryClient), variables))

export const downgradeToStarter = (variables: VariablesOf<ReturnType<typeof downgradeToStarterOptions>>) =>
	Effect.suspend(() => mutate(downgradeToStarterOptions(readApi().queryClient), variables))

export const syncCheckoutSession = (variables: VariablesOf<ReturnType<typeof syncCheckoutSessionOptions>>) =>
	Effect.suspend(() => mutate(syncCheckoutSessionOptions(readApi().queryClient), variables))

export const resyncSeats = (variables: VariablesOf<ReturnType<typeof resyncSeatsOptions>>) =>
	Effect.suspend(() => mutate(resyncSeatsOptions(readApi().queryClient), variables))

export const applyPromotionCode = (variables: VariablesOf<ReturnType<typeof applyPromotionCodeOptions>>) =>
	Effect.suspend(() => mutate(applyPromotionCodeOptions(readApi().queryClient), variables))
