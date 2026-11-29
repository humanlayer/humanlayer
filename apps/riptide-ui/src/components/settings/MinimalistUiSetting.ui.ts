import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { useSettingsStore } from '@/hooks/stores/settingsStore'

const MinimalistUiSettingMessage = UiSchema.TaggedEnum({
	ChangedMinimalistUi: { enabled: Schema.Boolean },
	ToggledMinimalistUi: { checked: Schema.Boolean },
})

const WriteMinimalistUi = Command.make(
	'app/settings/WriteMinimalistUi',
	{ args: { enabled: Schema.Boolean } },
	({ enabled }) =>
		Effect.sync(() => useSettingsStore.getState().setMinimalistUiEnabled(enabled)).pipe(Effect.as(Component.noop)),
)

export const MinimalistUiSetting = Html.component({
	name: 'MinimalistUiSetting',
	model: Schema.Struct({ enabled: Schema.Boolean }),
	message: MinimalistUiSettingMessage,
}).make({
	init: ($) => $.set({ enabled: useSettingsStore.getState().minimalistUiEnabled }),
	update: {
		ChangedMinimalistUi: ($, { enabled }) => $.evolve({ enabled }),
		ToggledMinimalistUi: ($, { checked }) =>
			$.evolve({ enabled: checked }).run(WriteMinimalistUi.make({ enabled: checked })),
	},
	subscriptions: () => [
		Subscription.make(
			'minimalist-ui',
			zustandStream(useSettingsStore, (state) => state.minimalistUiEnabled).pipe(
				Stream.map((enabled) => MinimalistUiSettingMessage.ChangedMinimalistUi({ enabled })),
			),
		),
	],
	view: (h, model) =>
		h.div.class('flex items-center justify-between gap-6').children(
			h.div
				.class('space-y-1')
				.children(
					Label(h).attr('for', 'minimalist-ui-enabled').children('Minimalist interface'),
					h.p
						.attr('id', 'minimalist-ui-description')
						.class('text-sm text-muted-foreground')
						.children(
							'Use a simpler layout on this device with the same tasks and sessions. Turn it off here to return to the standard interface.',
						),
				),
			Switch(h, {
				checked: model.enabled,
				onCheckedChange: (checked) => MinimalistUiSettingMessage.ToggledMinimalistUi({ checked }),
			}).attrs({ id: 'minimalist-ui-enabled', 'aria-describedby': 'minimalist-ui-description' }),
		),
})
