import type {
	PullRequestMutation,
	PullRequestMutationType,
} from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/mutate'
import type {
	CheckRowType,
	MergeMethod,
	PullRequestMergeStateType,
	PullRequestRowType,
} from '@humanlayer/streams/pr-status'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import { PullRequestMergeRow as PullRequestMergeRowUi, PullRequestMergeRowEvents } from './PullRequestMergeRow.ui'

export interface PullRequestMergeRowProps {
	pullRequest: PullRequestRowType
	/** The row's merge state; the row renders nothing until a panel query has filled it. */
	merge: PullRequestMergeStateType
	checks: CheckRowType[]
	method: MergeMethod
	onMethodChange: (method: MergeMethod) => void
	/** The mutation in flight, or null. The row is inert while one is. */
	busy: PullRequestMutationType | null
	/** What GitHub or the server said when the last mutation failed, or null. */
	error: string | null
	onMutate: (mutation: PullRequestMutation) => void
}

/**
 * GitHub's merge button at the bottom of the panel, with its label, colour and enabled rules,
 * the auto-merge form of it, the armed sentence, the draft row, and the lifecycle links under
 * it. Nothing is optimistic: the row re-derives from the stream once the write has landed.
 */
export const PullRequestMergeRow: FC<PullRequestMergeRowProps> = ({
	pullRequest,
	merge,
	checks,
	method,
	onMethodChange,
	busy,
	error,
	onMutate,
}) => (
	<Island
		component={PullRequestMergeRowUi}
		props={{ pullRequest, merge, checks, method, busy, error }}
		onEmit={(event) =>
			PullRequestMergeRowEvents.match(event, {
				PickedMethod: ({ method: picked }) => onMethodChange(picked),
				RequestedMutation: ({ mutation }) => onMutate(mutation),
			})
		}
	/>
)
