import type { RefObject } from 'react'

import { Island } from '../../effect-ui/Island'
import { ArtifactCommentDeleteDialog as ArtifactCommentDeleteDialogUi } from './ArtifactCommentDeleteDialog.ui'

export interface ArtifactCommentDeleteDialogProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	onConfirm: () => void
	target: 'reply' | 'root'
	replyCount?: number
	pending: boolean
	error?: string | null
	returnFocusRef?: RefObject<HTMLElement | null>
	hotkeyScope?: string
}

export function ArtifactCommentDeleteDialog({
	open,
	onOpenChange,
	onConfirm,
	target,
	replyCount = 0,
	pending,
	error,
	returnFocusRef,
	hotkeyScope,
}: ArtifactCommentDeleteDialogProps) {
	return (
		<Island
			component={ArtifactCommentDeleteDialogUi}
			props={{ open, target, replyCount, pending, error, returnFocusRef, hotkeyScope }}
			onEmit={(event) => {
				if (event._tag === 'Confirmed') {
					onConfirm()
				} else {
					onOpenChange(false)
				}
			}}
		/>
	)
}
