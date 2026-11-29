import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { CollaborationParticipant } from '@/hooks/session-detail/response-editor-presence'

import { MultiplayerPromptingStatus as MultiplayerPromptingStatusUi } from './MultiplayerPromptingStatus.ui'

export interface MultiplayerPromptingParticipant {
	id: string
	email: string
	firstName?: string
	lastName?: string
	profilePictureUrl?: string
}

interface MultiplayerPromptingStatusBaseProps {
	participants: MultiplayerPromptingParticipant[]
	liveParticipants?: readonly CollaborationParticipant[]
	checkingPresence?: boolean
	countdown: string
}

/**
 * Live code renders this in exactly two shapes: a read-only collaborator badge
 * (`isOwner: false`) and an owner control whose button always opens the manage
 * dialog (`isOwner: true`). The owner variant therefore requires `onManage` so
 * the button can never render inert.
 */
export type MultiplayerPromptingStatusProps = MultiplayerPromptingStatusBaseProps &
	({ isOwner: false } | { isOwner: true; onManage: () => void })

export function MultiplayerPromptingStatus(props: MultiplayerPromptingStatusProps) {
	const { participants, liveParticipants, checkingPresence, countdown, isOwner } = props
	return (
		<Island
			component={MultiplayerPromptingStatusUi}
			props={{ participants, liveParticipants, checkingPresence, countdown, isOwner }}
			onEmit={() => {
				if (props.isOwner)
					// Stories render the owner shape without a handler, as React did.
					props.onManage?.()
			}}
		/>
	)
}
