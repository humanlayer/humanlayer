import type { Html } from '@effect/ui/html'
import type { PullRequestRowType } from '@humanlayer/streams/pr-status'
import { GitMerge, GitPullRequestArrow, GitPullRequestClosed, GitPullRequestDraft } from 'lucide'

import { cn } from '@/lib/utils'

import { type PillIcon, StatusPill } from './StatusPill.ui'

export type PullRequestLifecycle = 'draft' | 'ready' | 'merged' | 'closed'

export interface PullRequestLifecycleStyle {
	readonly label: string
	readonly className: string
}

// `--terminal-success` has no `@theme` alias, so it stays an arbitrary value.
export const PULL_REQUEST_LIFECYCLES: Record<PullRequestLifecycle, PullRequestLifecycleStyle> = {
	draft: {
		label: 'Draft',
		className: 'border-dashed text-muted-foreground border-muted-foreground/50',
	},
	ready: {
		label: 'Ready',
		className: 'text-[var(--terminal-success)] border-[var(--terminal-success)]/50',
	},
	merged: { label: 'Merged', className: 'text-accent border-accent/50' },
	closed: { label: 'Closed', className: 'text-destructive border-destructive/50' },
}

export const pullRequestLifecycleOf = (
	pullRequest: Pick<PullRequestRowType, 'state' | 'isDraft'>,
): PullRequestLifecycle => {
	if (pullRequest.state === 'merged') return 'merged'
	if (pullRequest.state === 'closed') return 'closed'
	return pullRequest.isDraft ? 'draft' : 'ready'
}

// The icon of each lifecycle as the name lucide-react exports plus lucide's node, as `Icon` takes them.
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
