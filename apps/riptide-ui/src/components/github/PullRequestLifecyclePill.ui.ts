import type { Html } from '@effect/ui/html'
import type { PullRequestRowType } from '@humanlayer/streams/pr-status'
import { GitMerge, GitPullRequestArrow, GitPullRequestClosed, GitPullRequestDraft } from 'lucide'

import { cn } from '@/lib/utils'

import { PULL_REQUEST_LIFECYCLES, pullRequestLifecycleOf, type PullRequestLifecycle } from './pull-request-lifecycle'
import { type PillIcon, StatusPill } from './StatusPill.ui'

// The icons of `PULL_REQUEST_LIFECYCLES` as the name lucide-react exports plus lucide's node, as `Icon` takes them.
const LIFECYCLE_ICONS: Readonly<Record<PullRequestLifecycle, PillIcon>> = {
	draft: ['GitPullRequestDraft', GitPullRequestDraft],
	ready: ['GitPullRequestArrow', GitPullRequestArrow],
	merged: ['GitMerge', GitMerge],
	closed: ['GitPullRequestClosed', GitPullRequestClosed],
}

/** Where a pull request is in its life: draft, ready, merged or closed. */
export const PullRequestLifecyclePill = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly pullRequest: Pick<PullRequestRowType, 'state' | 'isDraft'>
		readonly class?: string | undefined
	},
) => {
	const lifecycleName = pullRequestLifecycleOf(input.pullRequest)
	const lifecycle = PULL_REQUEST_LIFECYCLES[lifecycleName]
	return StatusPill(h, {
		icon: LIFECYCLE_ICONS[lifecycleName],
		label: lifecycle.label,
		className: cn(lifecycle.className, input.class),
		testId: 'pull-request-lifecycle-pill',
	})
}
