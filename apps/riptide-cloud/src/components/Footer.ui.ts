import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { ThemeSelector } from '@humanlayer/ui/components/theme-selector.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Effect, Schema, Stream } from 'effect'
import { Settings } from 'lucide'

import { BillingFooterIndicators } from '@/components/BillingFooterIndicators.ui'
import { OrganizationSwitcher } from '@/components/OrganizationSwitcher.ui'
import { SettingsDialog } from '@/components/SettingsDialog.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { isSyncingStream } from '@/hooks/useIsSyncing.ui'

const FooterMessage = UiSchema.TaggedEnum({
	ChangedSyncing: { isSyncing: Schema.Boolean },
	ClickedSettings: {},
})

const OpenSettings = Command.make('cloud/footer/OpenSettings', {}, () =>
	Effect.sync(() => {
		useSettingsStore.getState().open()
		return Component.noop
	}),
)

// The footer bar: `Footer(h, { key? })`. The settings dialog is drawn as the footer's last child (it is a top-layer
// dialog, so it adds nothing to the layout) where React drew it as the footer's sibling.
export const Footer = Html.component({
	name: 'CloudFooter',
	model: Schema.Struct({ isSyncing: Schema.Boolean }),
	message: FooterMessage,
	restore: false,
}).make({
	init: () => ({ isSyncing: false }),
	update: {
		ChangedSyncing: ($, { isSyncing }) => $.evolve({ isSyncing }),
		ClickedSettings: ($) => $.evolve({}).run(OpenSettings.make({})),
	},
	subscriptions: () => [
		Subscription.make(
			'syncing',
			isSyncingStream().pipe(Stream.map((isSyncing) => FooterMessage.ChangedSyncing({ isSyncing }))),
		),
	],
	view: (h, model) =>
		h.footer.class('flex-none border-t border-border bg-background').children(
			h.div.class('flex items-center justify-between px-4 py-2').children(
				h.div
					.class('flex items-center gap-2 text-xs text-muted-foreground font-mono uppercase tracking-wider')
					.children(
						'HumanLayer Cloud',
						BillingFooterIndicators(h, { props: {} }),
						model.isSyncing &&
							SyncGridAnimation(h, {
								variant: 'snake',
								size: 'xs',
								speed: 120,
								class: 'text-muted-foreground',
							}),
					),
				h.div.class('flex items-center gap-2').children(
					Tooltip(h, {
						key: 'settings',
						props: {},
						view: (tooltip) =>
							TooltipTrigger(
								tooltip,
								h.button
									.on('click', FooterMessage.ClickedSettings())
									.class(
										'cursor-pointer px-1.5 py-0.5 text-xs font-mono border border-border bg-background text-foreground hover:bg-accent/10 transition-colors focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none',
									)
									.attr('aria-label', 'Settings'),
							).children(
								Icon(h, 'Settings', Settings, { class: 'w-3 h-3' }),
								TooltipContent(h, tooltip, { children: ['Settings'] }),
							),
					}),
					ThemeSelector(h, {
						props: { enableHotkeys: true, showTooltip: true },
						onEmit: { OpenChanged: () => undefined },
					}),
					OrganizationSwitcher(h, { key: 'organization-switcher' }),
				),
			),
			SettingsDialog(h, { props: {} }),
		),
})
