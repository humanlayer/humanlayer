import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import { WiredOpenPullRequestRow as WiredOpenPullRequestRowUi } from './WiredOpenPullRequestRow.ui'

/** The session a send goes to; null on a task page, where the prompt is copied instead. */
export const WiredOpenPullRequestRow: FC<{ sessionId: string | null }> = ({ sessionId }) => (
	<Island component={WiredOpenPullRequestRowUi} props={{ sessionId }} />
)
