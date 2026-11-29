import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema } from 'effect'
import { PanelRightClose, PanelRightOpen } from 'lucide'

export const RightSidebarToggleButtonProps = Schema.Struct({
	sidebarCollapsed: Schema.Boolean,
})

export const RightSidebarToggleButtonEvents = UiSchema.TaggedEnum({ RequestedToggleSidebar: {} })

const RightSidebarToggleButtonMessage = UiSchema.TaggedEnum({ ClickedToggleSidebar: {} })

/**
 * Open/close button for the right sidebar, mirroring LeftSidebarToggleButton.
 * The `s` / `⇧S` hotkeys cycle tabs before collapsing; the button is a plain
 * toggle, with the shortcuts surfaced in the tooltip.
 */
export const RightSidebarToggleButton = Html.component({
	name: 'RightSidebarToggleButton',
	props: RightSidebarToggleButtonProps,
	model: Schema.Struct({}),
	message: RightSidebarToggleButtonMessage,
	events: RightSidebarToggleButtonEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedToggleSidebar: ($) => $.emit(RightSidebarToggleButtonEvents.RequestedToggleSidebar()),
	},
	view: (h) => {
		const { sidebarCollapsed } = h.props
		const label = sidebarCollapsed ? 'Open sidebar' : 'Close sidebar'
		return Tooltip(h, {
			props: { side: 'bottom' },
			view: (tooltip) =>
				TooltipTrigger(
					tooltip,
					Button(h, { type: 'button', size: 'sm', variant: 'ghost' })
						.attr('aria-label', label)
						.on('click', () => RightSidebarToggleButtonMessage.ClickedToggleSidebar()),
				).children(
					sidebarCollapsed
						? Icon(h, 'PanelRightOpen', PanelRightOpen, { class: 'size-4' })
						: Icon(h, 'PanelRightClose', PanelRightClose, { class: 'size-4' }),
					TooltipContent(h, tooltip, {
						children: [
							h.p
								.class('flex items-center gap-1')
								.children(
									label,
									' ',
									KeyboardShortcut(h, { size: 'xs' }).children('S'),
									KeyboardShortcut(h, { size: 'xs' }).children('⇧+S'),
								),
						],
					}),
				),
		})
	},
})
