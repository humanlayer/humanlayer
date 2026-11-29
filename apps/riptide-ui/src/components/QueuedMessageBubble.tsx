import type { ConversationSender } from '@humanlayer/ui/components/conversation-stream'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import { QueuedMessageBubble as QueuedMessageBubbleUi, QueuedMessageBubbleEvents } from './QueuedMessageBubble.ui'

interface QueuedMessageBubbleProps {
	id: string
	content: string
	createdAt: bigint
	capabilities: QueuedMessageActionCapabilities
	onDelete: (messageId: string) => void
	onSendNow: (messageId: string) => void
	onEdit: (messageId: string, content: string) => void
	sender?: ConversationSender
	showSenderName: boolean
}

export interface QueuedMessageActionCapabilities {
	canDelete: boolean
	canSendNow: boolean
	canEdit: boolean
}

export function QueuedMessageBubble({
	id,
	content,
	capabilities,
	onDelete,
	onSendNow,
	onEdit,
	sender,
	showSenderName,
}: QueuedMessageBubbleProps) {
	return (
		<Island
			component={QueuedMessageBubbleUi}
			islandKey={id}
			props={{ content, capabilities, sender, showSenderName }}
			onEmit={(event) =>
				QueuedMessageBubbleEvents.match(event, {
					RequestedDelete: () => onDelete(id),
					RequestedSendNow: () => onSendNow(id),
					RequestedEdit: ({ content: edited }) => onEdit(id, edited),
				})
			}
		/>
	)
}
