import type { Html } from '@effect/ui/html'
import type { ConversationSender } from '@humanlayer/ui/components/conversation-stream'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { Tooltip, TooltipContent, TooltipLabelTrigger, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { ChevronDown, ChevronUp } from 'lucide'

import { QueuedMessageBubble } from './QueuedMessageBubble.ui'

export interface QueuedMessagesCapabilities {
	canDelete: boolean
	canSendNow: boolean
	canEdit: boolean
	canChangeBatchPreference: boolean
}

interface QueuedMessageRow {
	readonly id: string
	readonly content: string
	readonly sender?: ConversationSender | undefined
}

// The docked pane above the composer. Draws nothing without messages:
// `QueuedMessagesPane(h, { messages, showSenderNames, isOpen, capabilities, preferBatchQueueDelivery, onToggle: () => msg, onDelete: (id) => msg, onSendNow: (id) => msg, onEdit: (id, content) => msg, onPreferBatchQueueDeliveryChange: (checked) => msg })`.
// Each bubble keeps its own edit state under a key of the message id.
export const QueuedMessagesPane = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly messages: ReadonlyArray<QueuedMessageRow>
		readonly showSenderNames: boolean
		readonly isOpen: boolean
		readonly capabilities: QueuedMessagesCapabilities
		readonly preferBatchQueueDelivery: boolean
		readonly onToggle: () => NoInfer<Msg> | undefined
		readonly onDelete: (messageId: string) => NoInfer<Msg> | undefined
		readonly onSendNow: (messageId: string) => NoInfer<Msg> | undefined
		readonly onEdit: (messageId: string, content: string) => NoInfer<Msg> | undefined
		readonly onPreferBatchQueueDeliveryChange: (checked: boolean) => NoInfer<Msg> | undefined
	},
) => {
	const { messages, isOpen, capabilities } = input
	if (messages.length === 0) {
		return h.text('')
	}

	// Borderless, same bg as the continue-session editor, and square bottom
	// corners: the pane docks flush on top of the editor as one composer unit.
	return h.div.class('shrink-0 rounded-t-lg bg-accent/5').children(
		h.div
			.class(
				'flex w-full items-center px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted/20 transition-colors',
			)
			.children(
				Tooltip(h, {
					key: 'toggle',
					props: {},
					view: (tooltip) =>
						TooltipTrigger(
							tooltip,
							h.button
								.attrs({ type: 'button' })
								.class('flex min-w-0 items-center gap-2 cursor-pointer')
								.on('click', () => input.onToggle()),
						).children(
							h.span.children(`${messages.length} Queued Message${messages.length !== 1 ? 's' : ''}`),
							isOpen
								? Icon(h, 'ChevronUp', ChevronUp, { class: 'h-3.5 w-3.5' })
								: Icon(h, 'ChevronDown', ChevronDown, { class: 'h-3.5 w-3.5' }),
							TooltipContent(h, tooltip, {
								children: [isOpen ? 'Collapse queued messages' : 'Expand queued messages'],
							}),
						),
				}),
				messages.length > 1 &&
					capabilities.canChangeBatchPreference &&
					Tooltip(h, {
						key: 'batch-mode',
						props: {},
						view: (tooltip) =>
							TooltipLabelTrigger(
								tooltip,
								h.label.class('flex items-center gap-2 cursor-pointer ml-4'),
							).children(
								h.span.children('Batch mode'),
								Switch(h, {
									checked: input.preferBatchQueueDelivery,
									onCheckedChange: (checked) => input.onPreferBatchQueueDeliveryChange(checked),
								}),
								TooltipContent(h, tooltip, {
									children: [
										'Batch mode sends all queued messages at once when the agent is ready for more input.',
										h.br,
										'Disabling it sends one queued message at a time.',
									],
								}),
							),
					}),
			),
		isOpen &&
			h.div.class('flex flex-col gap-1.5 px-2 pb-2 max-h-[120px] overflow-y-auto').children(
				messages.map((message) =>
					QueuedMessageBubble(h, {
						key: message.id,
						props: {
							content: message.content,
							capabilities,
							sender: message.sender,
							showSenderName: input.showSenderNames,
						},
						onEmit: {
							RequestedDelete: () => input.onDelete(message.id),
							RequestedSendNow: () => input.onSendNow(message.id),
							RequestedEdit: ({ content }) => input.onEdit(message.id, content),
						},
					}),
				),
			),
	)
}
