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

// Polls user settings every 10s and writes effective/org/user settings into the Zustand settings store so they are
// available app-wide. Draws nothing: `SettingsSyncHandler(h, { props: {} })`.
export const SettingsSyncHandler = Html.component({
	name: 'SettingsSyncHandler',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	subscriptions: () => [Subscription.make('settings-sync', settingsSyncStream)],
	view: (h) => h.text(''),
})
