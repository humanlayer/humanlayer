import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { PullRequestRowType } from '@humanlayer/streams/pr-status'
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleRoot,
	CollapsibleTrigger,
} from '@humanlayer/ui/components/collapsible.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { ChevronRight } from 'lucide'

import { cn } from '@/lib/utils'

import { FailingCheckCountBadge } from './FailingCheckCountBadge.ui'
import { PullRequestLifecyclePill } from './PullRequestLifecyclePill.ui'

/**
 * One repository and branch of a session: a collapsible header over its pull request panel.
 *
 * Call: `GitHubRepoSection(h, { key, name, branch, failingCheckCount, onOpenChange: (open) => msg, children: [panel] })`.
 * `open` makes it controlled and `onOpenChange` then only reports the request, as in React. `children` is a children
 * array drawn only while the section is open, as Radix unmounted a closed panel's children. Give each section drawn in
 * one view its own `key`: the collapsible is a headless child.
 */
export const GitHubRepoSection = <Msg, C extends View.Children<Msg>>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly name: string
		readonly branch: string
		/** The branch the session is checked out on: lit so it stands out from the rest of the task's. */
		readonly isCurrent?: boolean | undefined
		readonly failingCheckCount: number
		/** Shown in the header while the section is shut, so a closed list still says where each one stands. */
		readonly pullRequest?: Pick<PullRequestRowType, 'state' | 'isDraft'> | null | undefined
		readonly open?: boolean | undefined
		readonly defaultOpen?: boolean | undefined
		readonly onOpenChange?: ((open: boolean) => Msg) | undefined
		readonly children: C
	},
) => {
	const { name, branch, open, onOpenChange, children } = input
	const isCurrent = input.isCurrent ?? false
	const pullRequest = input.pullRequest ?? null
	const defaultOpen = input.defaultOpen ?? true
	return Collapsible(h, {
		key: input.key,
		props: { open, defaultOpen: open === undefined ? defaultOpen : undefined },
		onEmit: { Toggled: ({ open: requested }) => onOpenChange?.(requested) },
		view: (collapsible) =>
			CollapsibleRoot(
				collapsible,
				h.div.attrs({ 'data-testid': 'github-repo-section' }).class('border border-border/70'),
			).children(
				CollapsibleTrigger(
					collapsible,
					h.button.class(
						cn(
							'group flex w-full min-w-0 items-center gap-1.5 bg-muted/30 px-2 py-1.5 text-left',
							isCurrent && 'border-l-2 border-accent pl-1.5',
						),
					),
				).children(
					Icon(h, 'ChevronRight', ChevronRight, {
						class: 'size-3 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-90',
					}),
					// Two lines at one size: the sidebar is too narrow to hold a repository and a branch
					// side by side without truncating both to nothing.
					h.span.class('flex min-w-0 flex-1 flex-col font-mono text-xs').children(
						h.span.attrs({ title: name }).class('min-w-0 truncate text-foreground').children(name),
						isCurrent
							? h.span
									.attrs({
										title: `${branch} · checked out in this session`,
										'data-testid': 'github-current-branch',
									})
									.class('flex min-w-0 items-center gap-1 text-accent')
									.children(
										h.span
											.attrs({ 'aria-hidden': 'true' })
											.class('size-1.5 shrink-0 rounded-full bg-accent'),
										h.span.class('min-w-0 truncate').children(branch),
									)
							: h.span
									.attrs({ title: branch })
									.class('min-w-0 truncate text-muted-foreground')
									.children(branch),
					),
					pullRequest
						? PullRequestLifecyclePill(h, { pullRequest, class: 'group-data-[state=open]:hidden' })
						: null,
					FailingCheckCountBadge(h, { count: input.failingCheckCount }),
				),
				CollapsibleContent(collapsible, h.div.class('px-1 pb-1 data-[state=closed]:hidden'))?.children(
					collapsible.open ? children : null,
				),
			),
	})
}
