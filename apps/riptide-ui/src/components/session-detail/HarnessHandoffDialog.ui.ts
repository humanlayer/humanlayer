import type { View } from '@effect/ui'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { Schema } from 'effect'

export const HarnessHandoffDialogProps = Schema.Struct({
	open: Schema.Boolean,
	targetLabel: Schema.String,
	modelOptions: Schema.Array(Schema.Struct({ value: Schema.String, label: Schema.String })),
	pending: Schema.Boolean,
})

export const HarnessHandoffDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
	Confirmed: { model: Schema.String, includeToolCalls: Schema.Boolean },
})

const HarnessHandoffDialogMessage = UiSchema.TaggedEnum({
	PickedModelSelect: { value: Schema.String },
	ToggledToolCalls: { checked: Schema.Boolean },
	ClickedCancel: {},
	ClickedConfirm: {},
	RequestedCloseDialog: {},
})

type HarnessHandoffDialogMessage = typeof HarnessHandoffDialogMessage.Type
type Content = View.Content<HarnessHandoffDialogMessage, never>

export const HarnessHandoffDialog = Html.component({
	name: 'HarnessHandoffDialog',
	props: HarnessHandoffDialogProps,
	model: Schema.Struct({ selectedModel: Schema.NullOr(Schema.String), includeToolCalls: Schema.Boolean }),
	message: HarnessHandoffDialogMessage,
	events: HarnessHandoffDialogEvents,
}).make({
	init: () => ({ selectedModel: null, includeToolCalls: true }),
	update: {
		PickedModelSelect: ($, { value }) => $.evolve({ selectedModel: value }),
		ToggledToolCalls: ($, { checked }) => $.evolve({ includeToolCalls: checked }),
		ClickedCancel: ($) => $.emit(HarnessHandoffDialogEvents.RequestedClose()),
		RequestedCloseDialog: ($) => $.emit(HarnessHandoffDialogEvents.RequestedClose()),
		ClickedConfirm: ($) =>
			$.emit(
				HarnessHandoffDialogEvents.Confirmed({
					model: $.model.selectedModel ?? $.props.modelOptions[0]?.value ?? '',
					includeToolCalls: $.model.includeToolCalls,
				}),
			),
	},
	view: (h, { selectedModel, includeToolCalls }) => {
		const { open, targetLabel, modelOptions, pending } = h.props
		const model = selectedModel ?? modelOptions[0]?.value ?? ''
		const toolCallsSwitch: Content = Switch(h, {
			checked: includeToolCalls,
			onCheckedChange: (checked) => HarnessHandoffDialogMessage.ToggledToolCalls({ checked }),
		}).attr('id', 'handoff-tool-calls')
		const modelSelect = Select(h, {
			props: {
				items: modelOptions,
				value: model,
				id: 'handoff-model',
				placeholder: 'Select a model',
			},
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => undefined,
				Picked: ({ value }) => HarnessHandoffDialogMessage.PickedModelSelect({ value }),
			},
			view: (select) =>
				h.div.class('space-y-2').children(
					Label(h).attr('for', 'handoff-model').children('Model'),
					SelectContent(h, select, {
						children: modelOptions.map((option) =>
							SelectItem(h, select, {
								value: option.value,
								children: [option.label],
							}),
						),
					}),
					SelectTrigger(h, select, {
						class: 'w-full',
						children: [SelectValue(h, select)],
					}),
				),
		})
		return Dialog(h, {
			props: { open },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => HarnessHandoffDialogMessage.RequestedCloseDialog(),
			},
			// The dialog is drawn in place in the top layer, so this element only encloses it.
			view: (dialog) => {
				const header: Content = DialogHeader(h).children(
					DialogTitle(h, dialog).children(`Hand off to ${targetLabel}`),
					DialogDescription(h, dialog).children('Continue in a new session with the full conversation.'),
				)
				const body: Content = h.div
					.class('space-y-5 py-2')
					.children(
						modelSelect,
						h.div
							.class('border-t border-border pt-4')
							.children(
								h.p.class('font-medium').children('Full conversation'),
								h.p
									.class('text-sm text-muted-foreground')
									.children('Every user and assistant message, in order.'),
							),
						h.div
							.class('flex items-start justify-between gap-4')
							.children(
								Label(h, { class: 'cursor-pointer font-normal' })
									.attr('for', 'handoff-tool-calls')
									.children(
										'Include tool calls and results',
										h.span
											.class('mt-1 block text-sm text-muted-foreground')
											.children('Commands, file reads, edits, and their output'),
									),
								toolCallsSwitch,
							),
						h.div
							.class('rounded-md border border-border p-3')
							.children(
								h.p.class('text-sm').children('Same task, worktree, and shared artifacts'),
								h.p
									.class('mt-1 text-sm text-muted-foreground')
									.children('The source session stays linked. Artifacts are not copied.'),
							),
					)
				const footer: Content = DialogFooter(h).children(
					Button(h, { variant: 'outline' })
						.disabled(pending)
						.on('click', HarnessHandoffDialogMessage.ClickedCancel())
						.children('Cancel'),
					Button(h, {})
						.disabled(!model || pending)
						.on('click', HarnessHandoffDialogMessage.ClickedConfirm())
						.children(`Hand off to ${targetLabel}`),
				)
				// SAFETY: DialogContent's element type carries an open requirement (`any`) from its parts; the dialog needs none.
				const content = DialogContent(h, dialog, {
					style: { width: 'min(90%, 34rem)', maxWidth: 'min(90%, 34rem)' },
					children: [header, body, footer],
				}) as Content | undefined
				return h.div.class('contents').children(content)
			},
		})
	},
})
