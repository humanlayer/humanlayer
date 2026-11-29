import { Subscription } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { SidebarItem } from '@humanlayer/ui/components/sidebar/types'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { Schema, type Stream } from 'effect'

import { useFocusStore } from '@/hooks/stores/focusStore'

import { visibleSidebarFocus } from './derive-project-sidebar'

// `useMountEffect(reconcile)`: the items the Subscription started with are the ones reconciled against. The parent
// re-keys the component when the rendered IDs change, so a new item list is a new mount.
const reconcileStream = (items: SidebarItem[]): Stream.Stream<never> =>
	heldStream({
		hold: () => {
			const reconcile = () => {
				const state = useFocusStore.getState()
				const current = state.focusedSidebarItem
				const next = visibleSidebarFocus(current, items)
				if (current?.id !== next?.id || current?.type !== next?.type) {
					state.setFocusedSidebarItem(next)
				}
			}
			reconcile()
			return useFocusStore.subscribe(reconcile)
		},
	})

// Keyed by the rendered IDs: handles route-seeded idle sessions, caps, archives and collapsed groups.
// Draw it as `ProjectSidebarFocusSync(h, { key: JSON.stringify(items), props: { items } })`. It draws nothing.
export const ProjectSidebarFocusSync = Html.component({
	name: 'ProjectSidebarFocusSync',
	props: Schema.Struct({ items: opaque<SidebarItem[]>() }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	subscriptions: ({ props }) => [Subscription.make('reconcile-focus', reconcileStream(props.items))],
	view: (h) => h.text(''),
})
