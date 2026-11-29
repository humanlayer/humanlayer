import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { Sparkles, X } from 'lucide'

import { isApplePlatform } from '@/hooks/hotkeys/platform-hotkeys'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { toggleMinimalistLayout } from '@/hooks/use-minimalist-layout.ui'

const MinimalistTryBannerMessage = UiSchema.TaggedEnum({
	ChangedTryItDismissed: { dismissed: Schema.Boolean },
	ClickedTryIt: {},
	ClickedDismiss: {},
})

const ToggleMinimalistLayout = Command.make('app/minimalist/ToggleMinimalistLayout', {}, () =>
	toggleMinimalistLayout.pipe(Effect.as(Component.noop)),
)

const DismissTryItBanner = Command.make('app/minimalist/DismissTryItBanner', {}, () =>
	Effect.sync(() => useSettingsStore.getState().dismissMinimalistBanner('tryIt')).pipe(Effect.as(Component.noop)),
)

/** Invites you to try the minimalist interface beta from the standard one, until you dismiss it. */
export const MinimalistTryBanner = Html.component({
	name: 'MinimalistTryBanner',
	props: Schema.Struct({}),
	model: Schema.Struct({ dismissed: Schema.Boolean }),
	message: MinimalistTryBannerMessage,
}).make({
	init: ($) => $.set({ dismissed: useSettingsStore.getState().minimalistBannersDismissed.tryIt }),
	update: {
		ChangedTryItDismissed: ($, { dismissed }) => $.evolve({ dismissed }),
		ClickedTryIt: ($) => $.run(ToggleMinimalistLayout.make({})),
		ClickedDismiss: ($) => $.run(DismissTryItBanner.make({})),
	},
	subscriptions: () => [
		Subscription.make(
			'try-it-dismissed',
			zustandStream(useSettingsStore, (state) => state.minimalistBannersDismissed.tryIt).pipe(
				Stream.map((dismissed) => MinimalistTryBannerMessage.ChangedTryItDismissed({ dismissed })),
			),
		),
	],
	view: (h, model) => {
		if (model.dismissed) {
			return h.text('')
		}
		return h.div
			.attrs({ role: 'status' })
			.class('flex items-center gap-2 border-b bg-muted/50 px-4 py-1.5 text-sm')
			.children(
				Icon(h, 'Sparkles', Sparkles, { class: 'h-4 w-4 shrink-0 text-muted-foreground' }),
				h.span
					.class('flex flex-1 flex-wrap items-center gap-x-2 gap-y-1')
					.children(
						h.span.children('Try the new minimalist UI beta.'),
						Button(h, { size: 'xs', variant: 'secondary' })
							.on('click', MinimalistTryBannerMessage.ClickedTryIt())
							.children('Try it now'),
						h.span.class('text-muted-foreground').children('or toggle with'),
						KeyboardShortcut(h, { size: 'xs' }).children(isApplePlatform() ? '⌘+K' : 'Ctrl+K'),
					),
				Button(h, { size: 'icon', variant: 'ghost', class: 'size-6' })
					.attrs({ title: 'Dismiss', 'aria-label': 'Dismiss minimalist UI banner' })
					.on('click', MinimalistTryBannerMessage.ClickedDismiss())
					.children(Icon(h, 'X', X, { class: 'h-3.5 w-3.5' })),
			)
	},
})
