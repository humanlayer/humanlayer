import { Subscription, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Checkbox } from '@humanlayer/ui/components/checkbox.ui'
import {
	Dialog,
	DialogContent,
	DialogDescriptionDiv,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema, Stream } from 'effect'
import { Send, TriangleAlert } from 'lucide'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

export interface RunningSubAgent {
	id: string
	displayName: string
	description: string
	toolCallCount: number
}

const RunningSubAgentSchema = Schema.Struct({
	id: Schema.String,
	displayName: Schema.String,
	description: Schema.String,
	toolCallCount: Schema.Number,
})

export const InterruptConfirmDialogProps = Schema.Struct({
	open: Schema.Boolean,
	runningSubAgents: Schema.Array(RunningSubAgentSchema),
	// Unused, as in the React component: the checkbox below is local state.
	silenced: Schema.Boolean,
})

// RequestedSilence is `onSilencedChange(true)`, the only value the dialog ever sends.
export const InterruptConfirmDialogEvents = UiSchema.TaggedEnum({
	RequestedSilence: {},
	Confirmed: {},
	Cancelled: {},
	RequestedClose: {},
})

const InterruptConfirmDialogMessage = UiSchema.TaggedEnum({
	ToggledDontShow: { checked: Schema.Boolean },
	ClickedConfirm: {},
	ClickedCancel: {},
	PressedConfirmShortcut: {},
	PressedEscape: {},
	RequestedCloseInterruptDialog: {},
})

const SCOPES = [HOTKEY_SCOPES.INTERRUPT_CONFIRM_DIALOG]

const DONT_SHOW_ID = 'dont-show-interrupt-again'

const dialogStyle = { width: 'min(90%, 42rem)', maxWidth: 'min(90%, 42rem)' }

const confirmShortcut = () =>
	typeof navigator !== 'undefined' && navigator.platform.includes('Mac') ? '⌘+Enter' : 'Ctrl+Enter'

// onSilencedChange(true) comes first, only when the box is checked, then onConfirm, then onOpenChange(false).
const confirmEvents = (dontShow: boolean) => {
	const closing = [InterruptConfirmDialogEvents.Confirmed(), InterruptConfirmDialogEvents.RequestedClose()]
	return dontShow ? [InterruptConfirmDialogEvents.RequestedSilence(), ...closing] : closing
}

const plural = (count: number) => (count !== 1 ? 's' : '')

// Draw it as `InterruptConfirmDialog(h, { props: { open, runningSubAgents, silenced }, onEmit: { RequestedSilence, Confirmed, Cancelled, RequestedClose } })`.
export const InterruptConfirmDialog = Html.component({
	name: 'InterruptConfirmDialog',
	props: InterruptConfirmDialogProps,
	model: Schema.Struct({ localDontShow: Schema.Boolean }),
	message: InterruptConfirmDialogMessage,
	events: InterruptConfirmDialogEvents,
}).make({
	init: () => ({ localDontShow: false }),
	update: {
		ToggledDontShow: ($, { checked }) =>
			checked
				? $.evolve({ localDontShow: true }).emit(InterruptConfirmDialogEvents.RequestedSilence())
				: $.evolve({ localDontShow: false }),
		ClickedConfirm: ($) => $.evolve({ localDontShow: false }).emit(...confirmEvents($.model.localDontShow)),
		PressedConfirmShortcut: ($) => $.evolve({ localDontShow: false }).emit(...confirmEvents($.model.localDontShow)),
		ClickedCancel: ($) =>
			$.evolve({ localDontShow: false }).emit(
				InterruptConfirmDialogEvents.Cancelled(),
				InterruptConfirmDialogEvents.RequestedClose(),
			),
		PressedEscape: ($) =>
			$.evolve({ localDontShow: false }).emit(
				InterruptConfirmDialogEvents.Cancelled(),
				InterruptConfirmDialogEvents.RequestedClose(),
			),
		RequestedCloseInterruptDialog: ($) => $.emit(InterruptConfirmDialogEvents.RequestedClose()),
	},
	subscriptions: ({ props }) => [
		props.open &&
			Subscription.make(
				'scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.INTERRUPT_CONFIRM_DIALOG,
					rootScopeDisabled: true,
					componentName: 'InterruptConfirmDialog',
				}),
			),
		props.open &&
			Subscription.make(
				'confirm',
				hotkeyStream('mod+enter', {
					enableOnFormTags: true,
					scopes: SCOPES,
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => InterruptConfirmDialogMessage.PressedConfirmShortcut())),
			),
		props.open &&
			Subscription.make(
				'escape',
				hotkeyStream('escape', {
					enableOnFormTags: true,
					scopes: SCOPES,
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => InterruptConfirmDialogMessage.PressedEscape())),
			),
	],
	view: (h, model) => {
		const { open, runningSubAgents } = h.props
		return Dialog(h, {
			props: { open },
			onEmit: {
				RequestedOpen: () => undefined,
				// onEscapeKeyDown and onPointerDownOutside preventDefault: only the close button and the footer buttons close it.
				RequestedClose: ({ reason }) =>
					reason === 'escape-key' || reason === 'outside-press'
						? undefined
						: InterruptConfirmDialogMessage.RequestedCloseInterruptDialog(),
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					class: 'overflow-hidden',
					style: dialogStyle,
					children: [
						DialogHeader(h).children(
							DialogTitle(h, dialog, {
								class: 'flex items-center gap-2 text-destructive text-base font-bold',
							}).children(
								Icon(h, 'TriangleAlert', TriangleAlert, { class: 'h-4 w-4' }),
								`Interrupt ${runningSubAgents.length} Running Sub-Agent${plural(runningSubAgents.length)}?`,
							),
							DialogDescriptionDiv(h, dialog, { class: 'space-y-2' }).children(
								h.p.children(
									'Interrupting will stop the following sub-agents. Running sub-agents cannot be resumed once interrupted.',
								),
							),
						),
						h.div.class('max-h-48 overflow-y-auto space-y-2 rounded-md border p-2').children(
							runningSubAgents.map((agent) =>
								h.div
									.key(agent.id)
									.class('flex items-center justify-between gap-2 px-2 py-1.5 rounded-sm bg-muted/50')
									.children(
										h.div
											.class('min-w-0 flex-1')
											.children(
												h.div.class('font-medium text-sm').children(agent.displayName),
												agent.description &&
													h.div
														.class('text-sm text-muted-foreground truncate')
														.children(agent.description),
											),
										h.span
											.class('text-xs text-muted-foreground whitespace-nowrap shrink-0')
											.children(`${agent.toolCallCount} tool call${plural(agent.toolCallCount)}`),
									),
							),
						),
						h.div.class('flex items-center gap-2 py-2').children(
							Checkbox(h, {
								key: DONT_SHOW_ID,
								id: DONT_SHOW_ID,
								checked: model.localDontShow,
								onCheckedChange: (checked) =>
									InterruptConfirmDialogMessage.ToggledDontShow({ checked }),
							}),
							Label(h, { class: 'text-sm text-muted-foreground cursor-pointer' })
								.attr('for', DONT_SHOW_ID)
								.children("Don't ask me again"),
						),
						DialogFooter(h, { class: 'flex justify-end gap-2 sm:justify-end' }).children(
							Button(h, { variant: 'secondary' })
								.on('click', InterruptConfirmDialogMessage.ClickedCancel())
								.children('Cancel', KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('Esc')),
							Button(h, { variant: 'default' })
								.on('click', InterruptConfirmDialogMessage.ClickedConfirm())
								.children(
									Icon(h, 'Send', Send, { class: 'h-3 w-3 mr-1' }),
									'Interrupt & Send',
									KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(confirmShortcut()),
								),
						),
					],
				}) ?? View.text(''),
		})
	},
})
