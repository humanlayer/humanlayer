import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import { OpenPullRequestRow as OpenPullRequestRowUi } from './OpenPullRequestRow.ui'
import type { OpenPullRequestDeliveryKind } from './useOpenPullRequestDelivery'

export interface OpenPullRequestRowProps {
	kind: OpenPullRequestDeliveryKind
	pending: boolean
	/** Holds a receipt in place of the button; the row stops rendering once the pull request lands. */
	sent: boolean
	error: string | null
	onOpen: (instructions: string | null) => void
}

export const OpenPullRequestRow: FC<OpenPullRequestRowProps> = ({ kind, pending, sent, error, onOpen }) => (
	<Island
		component={OpenPullRequestRowUi}
		props={{ kind, pending, sent, error }}
		onEmit={(event) => onOpen(event.instructions)}
	/>
)
