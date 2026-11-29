import { Island } from '../../effect-ui/Island'
import type { ArtifactDeliveryCapability } from '../../artifact-viewer-v2/delivery/types'
import type { ProjectedDiffThread } from '../../lib/diff-review/project-diff-comments'
import { DiffCommentThread as DiffCommentThreadUi } from './diff-comment-thread.ui'

export type DiffCommentDeliveryMode = 'send' | 'send-and-resolve'

export interface DiffCommentThreadProps {
	readonly thread: ProjectedDiffThread
	readonly className?: string
	readonly taskId?: string
	readonly currentUserId?: string
	readonly currentUserDisplayName?: string
	readonly currentUserAvatarUrl?: string
	readonly deliveryMode?: DiffCommentDeliveryMode
	readonly deliveryCapability?: ArtifactDeliveryCapability
	readonly onDeliveryModeChange?: (mode: DiffCommentDeliveryMode) => void
	readonly onReply?: (input: { taskId: string; rootCommentId: string; contentText: string; contentJson: string }) => Promise<boolean>
	readonly onEdit?: (input: { commentId: string; contentText: string; contentJson: string }) => Promise<boolean>
	readonly onDelete?: (input: { commentId: string }) => Promise<void> | void
	readonly onCopyLink?: (input: { rootCommentId: string }) => void
	readonly onResolve?: (input: { commentId: string; isResolved: boolean }) => Promise<void> | void
	readonly onDeliver?: (input: { rootCommentId: string; mode: DiffCommentDeliveryMode }) => Promise<void> | void
	readonly replyRequest?: { readonly rootId: string; readonly requestId: number }
	/** Hide the C hotkey hint where the diff's keyboard navigation does not reach (e.g. the comments panel). */
	readonly showReplyShortcut?: boolean
}

export type DiffCommentThreadInteractionProps = Omit<DiffCommentThreadProps, 'thread' | 'className'>

export function DiffCommentThread({
	thread,
	className,
	taskId,
	currentUserId,
	deliveryMode = 'send-and-resolve',
	deliveryCapability = { kind: 'send', sessionId: 'diff-comment-thread' },
	onDeliveryModeChange,
	onReply,
	onEdit,
	onDelete,
	onCopyLink,
	onResolve,
	onDeliver,
	replyRequest,
	showReplyShortcut = true,
}: DiffCommentThreadProps) {
	return (
		<Island
			component={DiffCommentThreadUi}
			props={{
				thread,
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
				showReplyShortcut,
			}}
			onEmit={(event) => {
				switch (event._tag) {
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
