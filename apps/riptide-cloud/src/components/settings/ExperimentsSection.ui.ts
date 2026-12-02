import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { env } from '@/env'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

const ExperimentsSectionMessage = UiSchema.TaggedEnum({
	ChangedBillingPreview: { enabled: Schema.Boolean },
	ToggledBillingPreview: { checked: Schema.Boolean },
})

const WriteBillingPreview = Command.make(
	'cloud/settings/WriteBillingPreview',
	{ args: { enabled: Schema.Boolean } },
	({ enabled }) =>
		Effect.sync(() => useSettingsStore.getState().setBillingPreviewEnabled(enabled)).pipe(
			Effect.as(Component.noop),
		),
)

// `ExperimentsSection(h, { props: {} })`.
export const ExperimentsSection = Html.component({
	name: 'ExperimentsSection',
	model: Schema.Struct({ billingPreviewEnabled: Schema.Boolean }),
	message: ExperimentsSectionMessage,
}).make({
	init: () => ({ billingPreviewEnabled: useSettingsStore.getState().billingPreviewEnabled }),
	update: {
		ChangedBillingPreview: ($, { enabled }) => $.evolve({ billingPreviewEnabled: enabled }),
		ToggledBillingPreview: ($, { checked }) => $.run(WriteBillingPreview.make({ enabled: checked })),
	},
	subscriptions: () => [
		Subscription.make(
			'billing-preview',
			zustandStream(useSettingsStore, (state) => state.billingPreviewEnabled).pipe(
				Stream.map((enabled) => ExperimentsSectionMessage.ChangedBillingPreview({ enabled })),
			),
		),
	],
	view: (h, model) =>
		h.section.children(
			h.div
				.class('mb-4')
				.children(
					h.h2.class('text-base font-semibold').children('Experiments'),
					h.p
						.class('text-sm text-muted-foreground')
						.children(
							'Opt-in previews for upcoming features. These toggles are local to this browser and do not affect other users.',
						),
				),
			h.div.class('space-y-2').children(
				h.div.class('grid grid-cols-[auto_12rem_1fr] gap-x-4 items-start py-2').children(
					env.billingEnforcementEnabled
						? h.div.class('w-10')
						: Switch(h, {
								checked: model.billingPreviewEnabled,
								onCheckedChange: (checked) =>
									ExperimentsSectionMessage.ToggledBillingPreview({ checked }),
								class: 'mt-0.5',
							}),
					Label(h, { class: 'text-sm font-medium' }).children('Billing Preview'),
					h.p
						.class('text-sm text-muted-foreground')
						.children(
							env.billingEnforcementEnabled
								? 'Billing is required in this environment and is always visible to admins.'
								: 'Show the dedicated Billing section on this settings page.',
						),
				),
			),
		),
})
