import { Island } from '@humanlayer/ui/effect-ui/Island'

import { ForkSelectorPanel as ForkSelectorPanelUi, ForkSelectorPanelEvents } from './ForkSelectorPanel.ui'

export interface ForkableMessage {
	id: string
	role: 'user' | 'assistant'
	content: string | null
	createdAt: Date
}

export interface ForkSelectorPanelProps {
	events: ForkableMessage[]
	selectedEventId: string | null
	onSelectEvent: (eventId: string) => void
	onCancel: () => void
	/** ID of the first user message — cannot be forked from */
	firstUserMessageId: string | null
	/** Called when Enter is pressed on a selected message — used to focus the prompt box */
	onConfirmSelection: () => void
}

export function ForkSelectorPanel({
	events,
	selectedEventId,
	onSelectEvent,
	onCancel,
	firstUserMessageId,
	onConfirmSelection,
}: ForkSelectorPanelProps) {
	return (
		<Island
			component={ForkSelectorPanelUi}
			props={{ events, selectedEventId, firstUserMessageId }}
			onEmit={(event) =>
				ForkSelectorPanelEvents.match(event, {
					RequestedSelectEvent: ({ eventId }) => onSelectEvent(eventId),
					RequestedCancel: onCancel,
					RequestedConfirmSelection: onConfirmSelection,
				})
			}
		/>
	)
}
