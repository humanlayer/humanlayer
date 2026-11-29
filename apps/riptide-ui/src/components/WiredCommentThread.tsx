import type { CommentThreadGroup } from '@humanlayer/ui/components/artifact-comment-panel'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { GetMarkdownContextForComment } from '@humanlayer/ui/lib/comment-utils'

import { WiredCommentThread as WiredCommentThreadUi } from './WiredCommentThread.ui'

export interface WiredCommentThreadProps {
	thread: CommentThreadGroup
	artifactFilename?: string
	/** Live call sites always supply the editor-derived context resolver. */
	getMarkdownContextForComment: GetMarkdownContextForComment
	onCollapse?: () => void
	isOutdated?: boolean
}

/**
 * App-connected comment leaf. The caller supplies only the thread and
 * presentation details that belong to its surface; identity, member data,
 * mutations, and the session-input bridge are derived here.
 */
export function WiredCommentThread({
	thread,
	artifactFilename,
	getMarkdownContextForComment,
	onCollapse,
	isOutdated,
}: WiredCommentThreadProps) {
	return (
		<Island
			component={WiredCommentThreadUi}
			props={{
				thread,
				artifactFilename,
				getMarkdownContextForComment,
				canCollapse: onCollapse !== undefined,
				isOutdated,
			}}
			onEmit={() => {
				onCollapse?.()
			}}
		/>
	)
}
