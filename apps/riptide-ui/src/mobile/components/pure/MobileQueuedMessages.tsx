import type { ConversationSender } from '@humanlayer/ui/components/conversation-stream'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import { MobileQueuedMessages as MobileQueuedMessagesUi, MobileQueuedMessagesEvents } from './MobileQueuedMessages.ui'

export interface MobileQueuedMessage {
	id: string
	content: string
	sender?: ConversationSender
	showSenderName?: boolean
}

export interface MobileQueuedMessagesProps {
	messages: MobileQueuedMessage[]
	/** Interrupt the running step and deliver this message now. */
	onSendNow?: (id: string) => void
	/** Remove the message from the queue. */
	onRemove?: (id: string) => void
}

/**
 * Compact mobile display of messages queued while the session is running, shown
 * between the message list and the composer (mirrors the desktop
 * QueuedMessagesPane placement). Display-first with send-now + remove actions;
 * inline editing is intentionally omitted on mobile for simplicity.
 */
export const MobileQueuedMessages: FC<MobileQueuedMessagesProps> = ({ messages, onSendNow, onRemove }) => (
	<Island
		component={MobileQueuedMessagesUi}
		props={{ messages, canSendNow: onSendNow !== undefined, canRemove: onRemove !== undefined }}
		onEmit={(event) =>
			MobileQueuedMessagesEvents.match(event, {
				RequestedSendNow: ({ id }) => onSendNow?.(id),
				RequestedRemove: ({ id }) => onRemove?.(id),
			})
		}
	/>
)
