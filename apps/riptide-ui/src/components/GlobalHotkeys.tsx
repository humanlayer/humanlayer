import { Island } from '@humanlayer/ui/effect-ui/Island'

import { useHorizontalTabs } from '@/components/horizontal-tabs/HorizontalTabsProvider'

import { GlobalHotkeys as GlobalHotkeysUi, GlobalHotkeysEvents } from './GlobalHotkeys.ui'

/**
 * Global hotkey handlers that apply across the entire application.
 * These handlers use the wildcard scope and are always active.
 */
export function GlobalHotkeys() {
	const { isAvailable: horizontalTabsAvailable, selectAdjacentTab } = useHorizontalTabs()

	return (
		<Island
			component={GlobalHotkeysUi}
			props={{ horizontalTabsAvailable }}
			onEmit={(event) =>
				GlobalHotkeysEvents.match(event, {
					RequestedSelectAdjacentTab: ({ direction }) => selectAdjacentTab(direction),
				})
			}
		/>
	)
}
