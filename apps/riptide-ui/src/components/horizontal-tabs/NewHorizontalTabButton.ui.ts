import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema } from 'effect'
import { Plus } from 'lucide'

import { cn } from '@/lib/utils'

import { HorizontalTabsProvider, HorizontalTabsProviderMessage } from './HorizontalTabsProvider.ui'

const NewHorizontalTabButtonMessage = UiSchema.TaggedEnum({ ClickedNewTab: {} })

// The "new workspace tab" button of the tab strip. It reads the nearest `HorizontalTabsProvider` and asks it to create the tab:
// with no provider above it, or one that is unavailable (mobile, not the desktop app) or full, it draws nothing, as React did.
// Draw it as `NewHorizontalTabButton(h, { props: { class: 'ml-2' } })` below a `HorizontalTabsProvider`; give each one drawn in a view its own `key`.
export const NewHorizontalTabButton = Html.component({
	name: 'NewHorizontalTabButton',
	props: Schema.Struct({ class: Schema.optional(Schema.String) }),
	model: Schema.Struct({}),
	message: NewHorizontalTabButtonMessage,
	reads: { tabs: { owner: HorizontalTabsProvider, optional: true } },
}).make({
	init: () => ({}),
	update: {
		ClickedNewTab: ($) => $.send(HorizontalTabsProvider, HorizontalTabsProviderMessage.RequestedCreateTasksTab()),
	},
	view: (h) => {
		const tabs = h.reads.tabs
		if (tabs === undefined || !tabs.isAvailable || !tabs.canCreateTab) {
			return h.text('')
		}
		return Tooltip(h, {
			props: { side: 'bottom' },
			view: (tooltip) =>
				TooltipTrigger(
					tooltip,
					Button(h, {
						type: 'button',
						variant: 'ghost',
						size: 'icon',
						class: cn('size-5 shrink-0', h.props.class),
					})
						.attr('aria-label', 'New workspace tab')
						.on('click', NewHorizontalTabButtonMessage.ClickedNewTab()),
				).children(
					Icon(h, 'Plus', Plus, { class: 'size-3' }),
					TooltipContent(h, tooltip, {
						children: [
							h.p
								.class('flex items-center gap-1')
								.children('New workspace tab ', KeyboardShortcut(h, { size: 'xs' }).children('⌘T')),
						],
					}),
				),
		})
	},
})
