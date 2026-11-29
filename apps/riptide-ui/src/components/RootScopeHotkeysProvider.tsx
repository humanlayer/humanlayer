import { Island } from '@humanlayer/ui/effect-ui/Island'

import { useHorizontalTabs } from '@/components/horizontal-tabs/HorizontalTabsProvider'

import {
	RootScopeHotkeysProvider as RootScopeHotkeysProviderUi,
	RootScopeHotkeysProviderEvents,
} from './RootScopeHotkeysProvider.ui'

/**
 * Registers hotkeys at the root scope level.
 * These hotkeys are available from anywhere in the app
 * as long as the root scope is not disabled.
 *
 * Note: The 'c' hotkey for creating sessions was moved to page-specific
 * handlers to avoid race conditions and enable context-aware behavior
 * (e.g., passing taskId from session/task detail pages).
 */
export function RootScopeHotkeysProvider() {
	const { closeTab, createTasksTab, isAvailable, selectTab, selectedTabId, tabs } = useHorizontalTabs()

	return (
		<Island
			component={RootScopeHotkeysProviderUi}
			props={{ isAvailable, selectedTabId, tabIds: tabs.map((tab) => tab.id) }}
			onEmit={(event) =>
				RootScopeHotkeysProviderEvents.match(event, {
					RequestedCreateTasksTab: () => createTasksTab(),
					RequestedSelectTab: ({ tabId }) => selectTab(tabId),
					RequestedCloseTab: ({ tabId }) => closeTab(tabId),
				})
			}
		/>
	)
}
