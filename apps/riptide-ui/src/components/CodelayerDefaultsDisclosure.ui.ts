import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { CODEX_REASONING_LEVELS_BY_MODEL } from '@humanlayer/ai/config'
import { FastModeToggle } from '@humanlayer/ui/components/fast-mode-toggle.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { getModelOptionsForAgentProvider, MODEL_OPTIONS } from '@humanlayer/ui/constants/models'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'
import { ChevronDown } from 'lucide'

import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { decideFastModeToggle, fastModeWarningAcknowledgedStream } from '@/hooks/useFastModeToggleGuard.ui'

const CodelayerDefaultsDisclosureMessage = UiSchema.TaggedEnum({
	ClickedToggleDefaults: {},
	ChangedCodexModel: { model: Schema.String },
	ChangedCodexEffort: { effort: Schema.String },
	ChangedCodexFastMode: { enabled: Schema.Boolean },
	ChangedFastModeWarningAcknowledged: { acknowledged: Schema.Boolean },
	PickedCodexModel: { value: Schema.String },
	PickedCodexEffort: { value: Schema.String },
	ToggledCodexFastMode: { next: Schema.Boolean },
})

const modelOptions = () => getModelOptionsForAgentProvider({ agent: 'codelayer', provider: 'codex' })
const reasoningLevels = () => CODEX_REASONING_LEVELS_BY_MODEL['gpt-5.5']

const WriteCodexModel = Command.make(
	'app/codelayer-defaults/WriteCodexModel',
	{ args: { model: Schema.String } },
	({ model }) =>
		Effect.sync(() => {
			const option = modelOptions().find((candidate) => candidate.value === model)
			if (option !== undefined) {
				useSettingsStore.getState().setDefaultCodelayerCodexModel(option.value)
			}
			return Component.noop
		}),
)

const WriteCodexEffort = Command.make(
	'app/codelayer-defaults/WriteCodexEffort',
	{ args: { effort: Schema.String } },
	({ effort }) =>
		Effect.sync(() => {
			const level = reasoningLevels()?.find((candidate) => candidate === effort)
			if (level !== undefined) {
				useSettingsStore.getState().setDefaultCodelayerCodexEffort(level)
			}
			return Component.noop
		}),
)

const WriteCodexFastMode = Command.make(
	'app/codelayer-defaults/WriteCodexFastMode',
	{ args: { enabled: Schema.Boolean } },
	({ enabled }) =>
		Effect.sync(() => {
			useSettingsStore.getState().setDefaultCodelayerCodexFastMode(enabled)
			return Component.noop
		}),
)

// The Codelayer Codex defaults in a collapsible block: model, reasoning effort and fast mode, all kept in the settings store.
// A first enable of fast mode before the warning was acknowledged does nothing here, as in the React version: this block
// has no warning dialog of its own (the settings page draws it).
export const CodelayerDefaultsDisclosure = Html.component({
	name: 'CodelayerDefaultsDisclosure',
	props: Schema.Struct({}),
	model: Schema.Struct({
		open: Schema.Boolean,
		codexModel: Schema.String,
		codexEffort: Schema.String,
		codexFastMode: Schema.Boolean,
		acknowledged: Schema.Boolean,
	}),
	message: CodelayerDefaultsDisclosureMessage,
}).make({
	init: ($) =>
		$.set({
			open: false,
			codexModel: useSettingsStore.getState().defaultCodelayerCodexModel,
			codexEffort: useSettingsStore.getState().defaultCodelayerCodexEffort,
			codexFastMode: useSettingsStore.getState().defaultCodelayerCodexFastMode,
			acknowledged: useSettingsStore.getState().fastModeWarningAcknowledged,
		}),
	update: {
		ClickedToggleDefaults: ($) => $.evolve({ open: (open) => !open }),
		ChangedCodexModel: ($, { model }) => $.evolve({ codexModel: model }),
		ChangedCodexEffort: ($, { effort }) => $.evolve({ codexEffort: effort }),
		ChangedCodexFastMode: ($, { enabled }) => $.evolve({ codexFastMode: enabled }),
		ChangedFastModeWarningAcknowledged: ($, { acknowledged }) => $.evolve({ acknowledged }),
		PickedCodexModel: ($, { value }) => $.run(WriteCodexModel.make({ model: value })),
		PickedCodexEffort: ($, { value }) => $.run(WriteCodexEffort.make({ effort: value })),
		ToggledCodexFastMode: ($, { next }) =>
			decideFastModeToggle($.model.acknowledged, next) === 'commit'
				? $.run(WriteCodexFastMode.make({ enabled: next }))
				: $.model,
	},
	subscriptions: () => [
		Subscription.make(
			'codex-model',
			zustandStream(useSettingsStore, (state) => state.defaultCodelayerCodexModel).pipe(
				Stream.map((model) => CodelayerDefaultsDisclosureMessage.ChangedCodexModel({ model })),
			),
		),
		Subscription.make(
			'codex-effort',
			zustandStream(useSettingsStore, (state) => state.defaultCodelayerCodexEffort).pipe(
				Stream.map((effort) => CodelayerDefaultsDisclosureMessage.ChangedCodexEffort({ effort })),
			),
		),
		Subscription.make(
			'codex-fast-mode',
			zustandStream(useSettingsStore, (state) => state.defaultCodelayerCodexFastMode).pipe(
				Stream.map((enabled) => CodelayerDefaultsDisclosureMessage.ChangedCodexFastMode({ enabled })),
			),
		),
		Subscription.make(
			'fast-mode-guard',
			fastModeWarningAcknowledgedStream().pipe(
				Stream.map((acknowledged) =>
					CodelayerDefaultsDisclosureMessage.ChangedFastModeWarningAcknowledged({ acknowledged }),
				),
			),
		),
	],
	view: (h, model) => {
		const levels = reasoningLevels()
		if (levels === undefined) {
			return h.text('')
		}
		const options = modelOptions()
		const selectedModelLabel =
			MODEL_OPTIONS.find((option) => option.value === model.codexModel)?.label ?? model.codexModel
		return h.div.class('border border-border bg-muted/20').children(
			h.button
				.attr('type', 'button')
				.class('flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm')
				.on('click', CodelayerDefaultsDisclosureMessage.ClickedToggleDefaults())
				.children(
					h.span.class('font-semibold text-foreground').children('Defaults'),
					h.span.class('flex items-center gap-2 text-muted-foreground text-xs').children(
						`${selectedModelLabel} · ${model.codexEffort}`,
						Icon(h, 'ChevronDown', ChevronDown, {
							class: cn('h-3.5 w-3.5 transition-transform', model.open && 'rotate-180'),
						}),
					),
				),
			model.open &&
				h.div.class('grid gap-3 border-t border-border p-3 sm:grid-cols-2').children(
					Select(h, {
						key: 'model',
						props: {
							items: options.map((option) => ({ value: option.value, label: option.label })),
							value: model.codexModel,
						},
						onEmit: {
							RequestedOpen: () => undefined,
							RequestedClose: () => undefined,
							Picked: ({ value }) => CodelayerDefaultsDisclosureMessage.PickedCodexModel({ value }),
						},
						view: (select) =>
							h.div.class('space-y-1.5').children(
								Label(h).children('Model'),
								SelectContent(h, select, {
									children: options.map((option) =>
										SelectItem(h, select, { value: option.value, children: [option.label] }),
									),
								}),
								SelectTrigger(h, select, { children: [SelectValue(h, select)] }),
							),
					}),
					Select(h, {
						key: 'effort',
						props: {
							items: levels.map((level) => ({ value: level, label: level })),
							value: model.codexEffort,
						},
						onEmit: {
							RequestedOpen: () => undefined,
							RequestedClose: () => undefined,
							Picked: ({ value }) => CodelayerDefaultsDisclosureMessage.PickedCodexEffort({ value }),
						},
						view: (select) =>
							h.div.class('space-y-1.5').children(
								Label(h).children('Effort'),
								SelectContent(h, select, {
									children: levels.map((level) =>
										SelectItem(h, select, {
											value: level,
											class: 'uppercase',
											children: [level],
										}),
									),
								}),
								SelectTrigger(h, select, { class: 'uppercase', children: [SelectValue(h, select)] }),
							),
					}),
					h.div.class('space-y-1.5').children(
						Label(h).children('Fast Mode'),
						FastModeToggle(h, {
							key: 'fast-mode',
							props: { enabled: model.codexFastMode, className: 'h-9 px-3' },
							onEmit: {
								Toggled: ({ next }) =>
									CodelayerDefaultsDisclosureMessage.ToggledCodexFastMode({ next }),
							},
						}),
					),
				),
		)
	},
})
