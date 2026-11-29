import { Island } from '../effect-ui/Island'
import { clearNewCommentDraft, NewCommentForm as NewCommentFormUi } from './new-comment-form.ui'

export interface PendingCommentAnchor {
	commentedUponBlockText: string
	previousBlockText: string | null
	nextBlockText: string | null
}

interface NewCommentFormProps {
	/** Artifact this new comment belongs to — scopes the persisted draft. */
	artifactId: string
	/** Return false when the comment was not accepted so the draft stays open. */
	onSubmit: (contentText: string, contentJson?: string, anchor?: PendingCommentAnchor) => boolean | void
	pendingCommentAnchor?: PendingCommentAnchor
	onCancelHighlight?: () => void
	currentUserDisplayName?: string
}

export function NewCommentForm({
	artifactId,
	onSubmit,
	pendingCommentAnchor,
	onCancelHighlight,
	currentUserDisplayName,
}: NewCommentFormProps) {
	return (
		<Island
			component={NewCommentFormUi}
			props={{
				artifactId,
				pendingCommentAnchor,
				canCancelHighlight: onCancelHighlight !== undefined,
				currentUserDisplayName,
			}}
			onEmit={(event) => {
				if (event._tag === 'CancelledHighlight') {
					onCancelHighlight?.()
					return
				}
				const accepted = onSubmit(event.contentText, event.contentJson, event.anchor)
				if (accepted === false) return
				clearNewCommentDraft(artifactId)
				onCancelHighlight?.()
			}}
		/>
	)
}
