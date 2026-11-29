import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import type { DiffFeedbackDeliveryTarget } from '@/components/diffs/delivery/use-diff-feedback-delivery'

import { WiredOpenPullRequestBar as WiredOpenPullRequestBarUi } from './WiredOpenPullRequestBar.ui'

export interface WiredOpenPullRequestBarProps {
	/** Whose diff this is. The scope and the send target both follow from it. */
	target: DiffFeedbackDeliveryTarget
	taskId: string
	/** Unsent review comments are the more urgent action, so the bar goes quiet while any are open. */
	openCommentCount: number
}

/**
 * One bar per branch the diff's task is checked out on that has no pull request. Only the current
 * branches: the rest of the task's are history, and a diff on screen is the work of the branch the
 * session holds now. A reader without the GitHub tab gets nothing, and the branch query does not run
 * for them.
 */
export const WiredOpenPullRequestBar: FC<WiredOpenPullRequestBarProps> = ({ target, taskId, openCommentCount }) => (
	<Island component={WiredOpenPullRequestBarUi} props={{ target, taskId, openCommentCount }} />
)
