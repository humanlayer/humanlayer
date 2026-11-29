import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema } from 'effect'
import { PanelLeftClose, PanelLeftOpen } from 'lucide'

import { formatShortcut, hotkeysCatalog } from '@/hotkeysCatalog'

export const LeftSidebarToggleButtonProps = Schema.Struct({
	sidebarCollapsed: Schema.Boolean,
})

export const LeftSidebarToggleButtonEvents = UiSchema.TaggedEnum({ RequestedToggleSidebar: {} })

const LeftSidebarToggleButtonMessage = UiSchema.TaggedEnum({ ClickedToggleSidebar: {} })

export const LeftSidebarToggleButton = Html.component({
	name: 'LeftSidebarToggleButton',
	props: LeftSidebarToggleButtonProps,
	model: Schema.Struct({}),
	message: LeftSidebarToggleButtonMessage,
	events: LeftSidebarToggleButtonEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedToggleSidebar: ($) => $.emit(LeftSidebarToggleButtonEvents.RequestedToggleSidebar()),
	},
	view: (h) => {
		const { sidebarCollapsed } = h.props
		const toggleSidebarKeys = formatShortcut(hotkeysCatalog.global.shortcuts.toggleSidebar.display)
		const label = sidebarCollapsed ? 'Open sidebar' : 'Close sidebar'
		return Tooltip(h, {
			props: { side: 'bottom' },
			view: (tooltip) =>
				TooltipTrigger(
					tooltip,
					Button(h, { type: 'button', size: 'sm', variant: 'ghost' })
						.attr('aria-label', label)
						.on('click', () => LeftSidebarToggleButtonMessage.ClickedToggleSidebar()),
				).children(
					sidebarCollapsed
						? Icon(h, 'PanelLeftOpen', PanelLeftOpen, { class: 'size-4' })
						: Icon(h, 'PanelLeftClose', PanelLeftClose, { class: 'size-4' }),
					TooltipContent(h, tooltip, {
						children: [
							h.p
								.class('flex items-center gap-1')
								.children(label, ' ', KeyboardShortcut(h, { size: 'xs' }).children(toggleSidebarKeys)),
						],
					}),
				),
		})
	},
})
