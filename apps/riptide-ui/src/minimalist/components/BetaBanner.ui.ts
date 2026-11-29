import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { X } from 'lucide'

import { isApplePlatform } from '@/hooks/hotkeys/platform-hotkeys'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { toggleMinimalistLayout } from '@/hooks/use-minimalist-layout.ui'

const BetaBannerMessage = UiSchema.TaggedEnum({
	ChangedBetaDismissed: { dismissed: Schema.Boolean },
	ClickedSwitchBack: {},
	ClickedDismiss: {},
})

const SwitchBackToStandardUi = Command.make('app/minimalist/SwitchBackToStandardUi', {}, () =>
	toggleMinimalistLayout.pipe(Effect.as(Component.noop)),
)

const DismissBetaBanner = Command.make('app/minimalist/DismissBetaBanner', {}, () =>
	Effect.sync(() => useSettingsStore.getState().dismissMinimalistBanner('beta')).pipe(Effect.as(Component.noop)),
)

/** Tells you this interface is a beta and how to get the standard one back, until you dismiss it. */
export const BetaBanner = Html.component({
	name: 'BetaBanner',
	props: Schema.Struct({}),
	model: Schema.Struct({ dismissed: Schema.Boolean }),
	message: BetaBannerMessage,
}).make({
	init: ($) => $.set({ dismissed: useSettingsStore.getState().minimalistBannersDismissed.beta }),
	update: {
		ChangedBetaDismissed: ($, { dismissed }) => $.evolve({ dismissed }),
		ClickedSwitchBack: ($) => $.run(SwitchBackToStandardUi.make({})),
		ClickedDismiss: ($) => $.run(DismissBetaBanner.make({})),
	},
	subscriptions: () => [
		Subscription.make(
			'beta-dismissed',
			zustandStream(useSettingsStore, (state) => state.minimalistBannersDismissed.beta).pipe(
				Stream.map((dismissed) => BetaBannerMessage.ChangedBetaDismissed({ dismissed })),
			),
		),
	],
	view: (h, model) => {
		if (model.dismissed) {
			return h.text('')
		}
		return h.div
			.attrs({ role: 'status' })
			.class('beta-banner')
			.children(
				h.span.children(
					'This is the beta of the new minimalist UI.',
					' ',
					h.button
						.attrs({ type: 'button' })
						.class('beta-banner-link')
						.on('click', BetaBannerMessage.ClickedSwitchBack())
						.children('Switch back to the old UI'),
					' ',
					'or toggle with ',
					h.span.class('kbd').children(isApplePlatform() ? '⌘+K' : 'Ctrl+K'),
				),
				h.button
					.attrs({ type: 'button', title: 'Dismiss', 'aria-label': 'Dismiss beta banner' })
					.class('iconbtn')
					.on('click', BetaBannerMessage.ClickedDismiss())
					.children(Icon(h, 'X', X, { class: 'i sm', strokeWidth: 1.6 })),
			)
	},
})
