import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema, Stream } from 'effect'

import { FOCUSED_AREAS } from '@/hooks/stores/focus-areas'
import { useFocusStore } from '@/hooks/stores/focusStore'

const SidebarWidgetHeaderStripMessage = UiSchema.TaggedEnum({
	ChangedRightPaneFocus: { isRightPaneFocused: Schema.Boolean },
})

const isRightPaneFocused = () => useFocusStore.getState().focusedArea === FOCUSED_AREAS.RIGHT_PANE

/**
 * Top strip of the full-height right sidebar. Matches the breadcrumb row's
 * height so the two rows read as one titlebar across the panel divider, doubles
 * as the window drag region, and hosts the controls that leave the breadcrumb
 * while the sidebar is open (host name, sidebar toggle).
 */
export const SidebarWidgetHeaderStrip = Html.component({
	name: 'SidebarWidgetHeaderStrip',
	model: Schema.Struct({ isRightPaneFocused: Schema.Boolean }),
	message: SidebarWidgetHeaderStripMessage,
	slots: ['content'],
}).make({
	init: () => ({ isRightPaneFocused: isRightPaneFocused() }),
	update: {
		ChangedRightPaneFocus: ($, { isRightPaneFocused: focused }) => $.evolve({ isRightPaneFocused: focused }),
	},
	subscriptions: () => [
		Subscription.make(
			'right-pane-focus',
			zustandStream(useFocusStore, (state) => state.focusedArea === FOCUSED_AREAS.RIGHT_PANE).pipe(
				Stream.map((focused) =>
					SidebarWidgetHeaderStripMessage.ChangedRightPaneFocus({ isRightPaneFocused: focused }),
				),
			),
		),
	],
	view: (h, model) =>
		h.div
			.attrs({ 'data-tauri-drag-region': 'true' })
			.class(
				cn(
					'flex h-9 shrink-0 items-center justify-end gap-2 overflow-hidden px-3 text-muted-foreground',
					model.isRightPaneFocused ? 'bg-foreground/6' : 'bg-foreground/3',
				),
			)
			.children(h.slots.content),
})
