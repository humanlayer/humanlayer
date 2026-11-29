import { Effect } from 'effect'

import { readRouter } from '@/effect-ui/router.ui'
import { MAX_HORIZONTAL_TABS, useHorizontalTabsStore } from '@/hooks/stores/horizontalTabsStore'

// `useMinimalistTabs()` was `useHorizontalTabs()` plus a `createTab`. Read the tabs as `useHorizontalTabs()` is read
// (`reads: { tabs: HorizontalTabsProvider }`, from `HorizontalTabsProvider.ui`); `createTab` is this Command body.
// Run it with the provider's `isAvailable`; on `'full'` show `minimalistTabLimitMessage` with the toast the `useUi()`
// `showToast` was: `$.send(UiProvider, UiStateMessage.ShowedToast({ text: minimalistTabLimitMessage }))`.
export type MinimalistTabCreation = 'unavailable' | 'created' | 'full'

export const minimalistTabLimitMessage = `You can open up to ${MAX_HORIZONTAL_TABS} tabs. Close a tab to open another.`

export const createMinimalistTab = (isAvailable: boolean): Effect.Effect<MinimalistTabCreation> =>
	Effect.suspend(() => {
		if (!isAvailable) {
			return Effect.succeed<MinimalistTabCreation>('unavailable')
		}
		const router = readRouter()
		const tab = useHorizontalTabsStore.getState().appendAndSelectTab('/', router.state.location.href)
		if (!tab) {
			return Effect.succeed<MinimalistTabCreation>('full')
		}
		return Effect.tryPromise(() => router.navigate({ href: tab.href, replace: true })).pipe(
			Effect.ignore,
			Effect.as<MinimalistTabCreation>('created'),
		)
	})
