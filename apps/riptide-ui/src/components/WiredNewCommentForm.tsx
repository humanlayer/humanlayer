import type { PendingCommentAnchor } from '@humanlayer/ui/components/new-comment-form'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { CommentMutationScope } from '@/hooks/useCommentActions'

import { WiredNewCommentForm as WiredNewCommentFormUi } from './WiredNewCommentForm.ui'

export interface WiredNewCommentFormProps extends CommentMutationScope {
	anchor?: PendingCommentAnchor
	/** Closes the surface and clears any editor-owned pending highlight. */
	onClose?: () => void
}

/**
 * App-connected new-comment leaf. Draft persistence remains in the pure form,
 * while mutation success and surface cleanup are coordinated here.
 */
export function WiredNewCommentForm({
	artifactId,
	taskId,
	resourceOwnerUserId,
	anchor,
	onClose,
}: WiredNewCommentFormProps) {
	return (
		<Island
			component={WiredNewCommentFormUi}
			props={{ artifactId, taskId, resourceOwnerUserId, anchor, canClose: onClose !== undefined }}
			onEmit={() => {
				onClose?.()
			}}
		/>
	)
}
