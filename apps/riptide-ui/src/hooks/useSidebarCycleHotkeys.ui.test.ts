import { describe, expect, it } from 'vitest'

import { sidebarCycleStepOf } from './useSidebarCycleHotkeys.ui'

const visibleTabs = ['graph', 'artifacts', 'auto-advance'] as const

describe('sidebarCycleStepOf', () => {
	it('expands to the first tab when collapsed and cycling forward', () => {
		expect(
			sidebarCycleStepOf({ direction: 'forward', visibleTabs, currentTab: 'artifacts', isCollapsed: true }),
		).toEqual({ expand: true, collapse: false, tab: 'graph', focus: 'sidebar' })
	})

	it('expands to the last tab when collapsed and cycling backward', () => {
		expect(
			sidebarCycleStepOf({ direction: 'backward', visibleTabs, currentTab: 'graph', isCollapsed: true }),
		).toEqual({ expand: true, collapse: false, tab: 'auto-advance', focus: 'sidebar' })
	})

	it('moves to the next and previous tab', () => {
		expect(
			sidebarCycleStepOf({ direction: 'forward', visibleTabs, currentTab: 'graph', isCollapsed: false }).tab,
		).toBe('artifacts')
		expect(
			sidebarCycleStepOf({ direction: 'backward', visibleTabs, currentTab: 'auto-advance', isCollapsed: false })
				.tab,
		).toBe('artifacts')
	})

	it('collapses past either end, and when the current tab is not visible going forward', () => {
		const collapsed = { expand: false, collapse: true, tab: null, focus: 'main' }
		expect(
			sidebarCycleStepOf({ direction: 'forward', visibleTabs, currentTab: 'auto-advance', isCollapsed: false }),
		).toEqual(collapsed)
		expect(
			sidebarCycleStepOf({ direction: 'backward', visibleTabs, currentTab: 'graph', isCollapsed: false }),
		).toEqual(collapsed)
		expect(
			sidebarCycleStepOf({ direction: 'forward', visibleTabs, currentTab: 'github', isCollapsed: false }),
		).toEqual(collapsed)
	})
})
