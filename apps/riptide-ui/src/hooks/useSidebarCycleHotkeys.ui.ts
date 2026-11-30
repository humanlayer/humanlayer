import { Stream } from 'effect'

import type { SidebarTab } from '@/components/sidebar-widget/sidebar-tabs'
import { appHotkeyStream } from '@/effect-ui/hotkeys.ui'

import type { HotkeyScope } from './hotkeys/scopes'

export type SidebarCycleDirection = 'forward' | 'backward'

// What one cycle does, in the order the hook did it: expand when collapsed or collapse past the end, switch to `tab` when
// there is one, then move keyboard focus to the sidebar or back to main.
export interface SidebarCycleStep {
	readonly expand: boolean
	readonly collapse: boolean
	readonly tab: SidebarTab | null
	readonly focus: 'sidebar' | 'main' | null
}

// `useSidebarCycleHotkeys`' `cycleForward` / `cycleBackward` as a pure step over the tabs, the current tab and whether the
// sidebar is collapsed now. Call it in `update` with `isCollapsed()` read at the press, then run the step's effects.
//   collapsed: expand, go to the first (forward) or last (backward) tab, focus the sidebar
//   open: go to the next or previous tab and focus the sidebar; past the last (or before the first) tab, collapse and focus main
export const sidebarCycleStepOf = (input: {
	readonly direction: SidebarCycleDirection
	readonly visibleTabs: ReadonlyArray<SidebarTab>
	readonly currentTab: SidebarTab
	readonly isCollapsed: boolean
}): SidebarCycleStep => {
	const { direction, visibleTabs, currentTab, isCollapsed } = input
	const forward = direction === 'forward'
	if (isCollapsed) {
		return {
			expand: true,
			collapse: false,
			tab: (forward ? visibleTabs[0] : visibleTabs.at(-1)) ?? null,
			focus: 'sidebar',
		}
	}
	const currentIndex = visibleTabs.indexOf(currentTab)
	const atEnd = forward ? currentIndex >= visibleTabs.length - 1 || currentIndex === -1 : currentIndex <= 0
	if (atEnd) {
		return { expand: false, collapse: true, tab: null, focus: 'main' }
	}
	const next = visibleTabs[forward ? currentIndex + 1 : currentIndex - 1]
	if (next === undefined) {
		return { expand: false, collapse: false, tab: null, focus: null }
	}
	return { expand: false, collapse: false, tab: next, focus: 'sidebar' }
}

// The hook's two `useAppHotkeys` (`s` and `shift+s`). Declare the Subscription only while the hook was `enabled`, keyed on
// `enabled` and the scopes' names.
//   enabled && Subscription.make('sidebar-cycle-hotkeys', sidebarCycleHotkeyStream(scopes).pipe(Stream.map(toMessage)))
export const sidebarCycleHotkeyStream = (scopes: HotkeyScope[]): Stream.Stream<SidebarCycleDirection> =>
	Stream.merge(
		appHotkeyStream('s', { preventDefault: true, scopes }).pipe(Stream.map((): SidebarCycleDirection => 'forward')),
		appHotkeyStream('shift+s', { preventDefault: true, scopes }).pipe(
			Stream.map((): SidebarCycleDirection => 'backward'),
		),
	)
