import { Island } from '@humanlayer/ui/effect-ui/Island'

import { InvitationListItem as InvitationListItemUi, InvitationListItemEvents } from './InvitationListItem.ui'

interface InvitationListItemProps {
	invitation: {
		id: string
		token: string
		organization?: {
			name?: string
			domains?: string[]
		} | null
	}
	onAccept: (token: string) => void
	isAccepting?: boolean
	disabled?: boolean
}

export function InvitationListItem({ invitation, onAccept, isAccepting, disabled }: InvitationListItemProps) {
	return (
		<Island
			component={InvitationListItemUi}
			islandKey={invitation.id}
			props={{ invitation, isAccepting, disabled }}
			onEmit={(event) =>
				InvitationListItemEvents.match(event, {
					RequestedAccept: ({ token }) => onAccept(token),
				})
			}
		/>
	)
}
