import { Island } from '@humanlayer/ui/effect-ui/Island'

import {
	QueueHeader as QueueHeaderPort,
	QueueHeaderEvents,
	QueuedMessage as QueuedMessagePort,
	QueuedMessageEvents,
} from '@/minimalist/components/QueuedMessage.ui'
import { useUi } from '@/minimalist/lib/ui-state'

/**
 * Above the queue: how many wait and, for the session's owner, the batch mode switch. The server reads the
 * owner's setting, so nobody else gets a switch that wouldn't change this session.
 */
export function QueueHeader({ count, ownerId }: { count: number; ownerId: string }) {
	const { showToast } = useUi()
	return (
		<Island
			component={QueueHeaderPort}
			props={{ count, ownerId }}
			onEmit={(event) =>
				QueueHeaderEvents.match(event, {
					RequestedToast: ({ text }) => showToast(text),
				})
			}
		/>
	)
}

export function QueuedMessage({
	sessionId,
	message,
	disabled,
	multiplayer = false,
}: {
	sessionId: string
	message: { id: string; content: string; user_id?: string | null }
	disabled: boolean
	multiplayer?: boolean
}) {
	const { showToast } = useUi()
	return (
		<Island
			component={QueuedMessagePort}
			props={{
				sessionId,
				message: { id: message.id, content: message.content, user_id: message.user_id },
				disabled,
				multiplayer,
			}}
			islandKey={`queued-message-${message.id}`}
			onEmit={(event) =>
				QueuedMessageEvents.match(event, {
					RequestedToast: ({ text }) => showToast(text),
				})
			}
		/>
	)
}
