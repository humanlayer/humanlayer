import { Island } from '../../effect-ui/Island'
import type { DiffCommentExcerpt } from '../../lib/diff-review/diff-comment-excerpt'
import type { ProjectedDiffThread } from '../../lib/diff-review/project-diff-comments'
import type { DiffCommentThreadInteractionProps } from './diff-comment-thread'
import { DiffCommentPanelCard as DiffCommentPanelCardUi } from './diff-comment-panel-card.ui'

export interface DiffCommentPanelCardProps extends DiffCommentThreadInteractionProps {
	readonly thread: ProjectedDiffThread
	readonly excerpt?: DiffCommentExcerpt
	readonly onJumpToThread?: (thread: ProjectedDiffThread) => void
	readonly className?: string
}

/**
 * One thread in the fullscreen review's comments panel: an anchor header
 * (file, lines, jump + resolve controls), the anchored diff excerpt when the
 * original patch is still available, and the shared `DiffCommentThread` body
 * (replies in order, reply/edit/delete/deliver actions).
 */
export function DiffCommentPanelCard({
	thread,
	excerpt,
	onJumpToThread,
	className,
	taskId,
	currentUserId,
	deliveryMode,
	deliveryCapability,
	onDeliveryModeChange,
	onReply,
	onEdit,
	onDelete,
	onCopyLink,
	onResolve,
	onDeliver,
	replyRequest,
}: DiffCommentPanelCardProps) {
	return (
		<Island
			component={DiffCommentPanelCardUi}
			islandKey={`panel-card-${thread.root.id}`}
			props={{
				thread,
				excerpt,
				canJump: Boolean(onJumpToThread),
				class: className,
				taskId,
				currentUserId,
				deliveryMode,
				deliveryCapability,
				canChangeDeliveryMode: Boolean(onDeliveryModeChange),
				onReply,
				onEdit,
				canDelete: Boolean(onDelete),
				canCopyLink: Boolean(onCopyLink),
				canResolve: Boolean(onResolve),
				canDeliver: Boolean(onDeliver),
				replyRequest,
			}}
			onEmit={(event) => {
				switch (event._tag) {
					case 'RequestedJump':
						onJumpToThread?.(thread)
						return
					case 'RequestedCopyLink':
						onCopyLink?.({ rootCommentId: event.rootCommentId })
						return
					case 'RequestedDelete':
						void onDelete?.({ commentId: event.commentId })
						return
					case 'RequestedResolve':
						void onResolve?.({ commentId: event.commentId, isResolved: event.isResolved })
						return
					case 'RequestedDeliver':
						void onDeliver?.({ rootCommentId: event.rootCommentId, mode: event.mode })
						return
					case 'RequestedDeliveryModeChange':
						onDeliveryModeChange?.(event.mode)
						return
				}
			}}
		/>
	)
}
