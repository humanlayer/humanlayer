import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { Island } from '../effect-ui/Island'
import type { UserInfo } from './comment-thread'
import { GeneralCommentSection as GeneralCommentSectionUi } from './general-comment-section.ui'

interface GeneralCommentSectionProps {
	threads: Array<{ root: ArtifactComment; replies: ArtifactComment[] }>
	onReply: (parentCommentId: string, contentText: string, contentJson: string) => void
	onDelete: (commentId: string) => void
	onEdit?: (commentId: string, contentText: string, contentJson: string) => void
	onResolve?: (commentId: string) => void
	onUnresolve?: (commentId: string) => void
	onCreateComment: (contentText: string, contentJson: string) => void
	currentUserId: string
	userLookup?: Map<string, UserInfo>
	currentUserDisplayName?: string
}

export function GeneralCommentSection({
	threads,
	onReply,
	onDelete,
	onEdit,
	onResolve,
	onUnresolve,
	onCreateComment,
	currentUserId,
	userLookup,
	currentUserDisplayName,
}: GeneralCommentSectionProps) {
	return (
		<Island
			component={GeneralCommentSectionUi}
			props={{
				threads,
				onReply,
				canEdit: onEdit !== undefined,
				canResolve: onResolve !== undefined,
				canUnresolve: onUnresolve !== undefined,
				currentUserId,
				userLookup,
				currentUserDisplayName,
			}}
			onEmit={(event) => {
				if (event._tag === 'Deleted') {
					onDelete(event.commentId)
				} else if (event._tag === 'Edited') {
					onEdit?.(event.commentId, event.contentText, event.contentJson)
				} else if (event._tag === 'Resolved') {
					onResolve?.(event.commentId)
				} else if (event._tag === 'Unresolved') {
					onUnresolve?.(event.commentId)
				} else if (event._tag === 'Created') {
					onCreateComment(event.contentText, event.contentJson)
				}
			}}
		/>
	)
}
