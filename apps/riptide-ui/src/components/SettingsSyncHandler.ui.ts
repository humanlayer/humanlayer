import { Subscription } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema, Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

const REFETCH_INTERVAL_MS = 10_000

// Every time the scope or the query's `dataUpdatedAt` changes, the React `SettingsStoreSync` remounted and re-ran
// its mount effect: the scope is stored, and the data applied when there is one.
const settingsSyncStream = bridgeStream(AuthBridge).pipe(
	Stream.map(({ user, organizationId }) => (user?.id && organizationId ? `${user.id}:${organizationId}` : null)),
	Stream.changes,
	Stream.switchMap((scope) =>
		apiQueryStream((api) => {
			const options = api.queryClient.auth.user.settings.get.queryOptions({ input: {} })
			return {
				...options,
				queryKey: [...options.queryKey, api.authScope],
				refetchInterval: REFETCH_INTERVAL_MS,
				enabled: scope !== null,
			}
		}).pipe(Stream.map((result) => ({ scope, data: result.data, dataUpdatedAt: result.dataUpdatedAt }))),
	),
	Stream.changesWith(
		(left, right) =>
			`${left.scope ?? 'signed-out'}:${left.dataUpdatedAt}` ===
			`${right.scope ?? 'signed-out'}:${right.dataUpdatedAt}`,
	),
	Stream.tap(({ scope, data }) =>
		Effect.sync(() => {
			const settings = useSettingsStore.getState()
			settings.setServerSettingsScope(scope)
			if (data && scope) {
				settings.applyServerSettings(data, scope)
			}
		}),
	),
	Stream.drain,
)

// Once the capabilities query settles (per scope, status and `dataUpdatedAt`, as the React `CapabilitiesStoreSync`
// remounted), its answer goes into the store; null (request failed) counts every integration as set up.
const capabilitiesSyncStream = bridgeStream(AuthBridge).pipe(
	Stream.map(({ user, organizationId }) => (user?.id && organizationId ? `${user.id}:${organizationId}` : null)),
	Stream.changes,
	Stream.switchMap((scope) =>
		apiQueryStream((api) => {
			const options = api.queryClient.integrations.getCapabilities.queryOptions({
				input: {},
				context: { silent: true },
			})
			return {
				...options,
				queryKey: [...options.queryKey, api.authScope],
				enabled: scope !== null,
				staleTime: Number.POSITIVE_INFINITY,
				gcTime: Number.POSITIVE_INFINITY,
				retry: false,
			}
		}).pipe(
			Stream.filter((result) => !result.isPending),
			Stream.map((result) => ({
				key: `${scope ?? 'signed-out'}:${result.status}:${result.dataUpdatedAt}`,
				capabilities: result.data ?? null,
			})),
		),
	),
	Stream.changesWith((left, right) => left.key === right.key),
	Stream.tap(({ capabilities }) =>
		Effect.sync(() => useSettingsStore.getState().applyIntegrationCapabilities(capabilities)),
	),
	Stream.drain,
)

// Polls user settings every 10s and writes effective/org/user settings into the Zustand settings store so they are
// available app-wide. Also fetches which integrations this deployment has set up, once per auth scope: the server
// fixes that answer at startup, so it never goes stale and is not retried. Draws nothing:
// `SettingsSyncHandler(h, { props: {} })`.
export const SettingsSyncHandler = Html.component({
	name: 'SettingsSyncHandler',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	subscriptions: () => [
		Subscription.make('settings-sync', settingsSyncStream),
		Subscription.make('capabilities-sync', capabilitiesSyncStream),
	],
	view: (h) => h.text(''),
})
