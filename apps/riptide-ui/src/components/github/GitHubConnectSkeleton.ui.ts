import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Github } from 'lucide'

import { cn } from '@/lib/utils'

import { GitHubRepoSection } from './GitHubRepoSection.ui'

const Bar = <Msg>(h: Html.H<Msg>, className?: string) => h.span.class(cn('block h-2 bg-muted', className))

const PlaceholderRow = <Msg>(h: Html.H<Msg>, label: string, children: ReadonlyArray<ReturnType<typeof Bar<Msg>>>) =>
	h.div
		.class('flex flex-col gap-1.5')
		.attr('data-testid', 'github-connect-skeleton-row')
		.children(h.span.class('font-mono text-[10px] tracking-wide text-muted-foreground').children(label), children)

const PlaceholderRows = <Msg>(h: Html.H<Msg>) =>
	h.div
		.class('flex flex-col gap-2.5 px-1 pb-1 pt-2')
		.attr('aria-hidden', 'true')
		.children(
			PlaceholderRow(h, 'Status', [
				Bar(h, 'w-[72%]'),
				h.span
					.class('flex gap-1')
					.children(
						h.span.class('block h-3.5 w-13 border border-border'),
						h.span.class('block h-3.5 w-13 border border-border'),
					),
			]),
			PlaceholderRow(h, 'Checks', [Bar(h, 'w-[26%]'), Bar(h, 'h-[3px] w-full'), Bar(h, 'w-[44%]')]),
			PlaceholderRow(h, 'Review', [Bar(h, 'w-[44%]')]),
			PlaceholderRow(h, 'Merge', [h.span.class('block h-6 w-full border border-border')]),
		)

const finePrintFor = <Msg>(h: Html.H<Msg>, orgName: string | null) =>
	orgName === null
		? ['Installs the HumanLayer GitHub App. Opens in your browser.']
		: [
				'Installs the HumanLayer GitHub App for ',
				h.span.class('text-foreground').children(orgName),
				'. Opens in your browser.',
			]

/**
 * The GitHub tab's section for a branch the session pushed before the organization connected GitHub: the real
 * repository and branch over grey placeholders for what a pull request would show, and the connect control under them.
 *
 * Call: `GitHubConnectSkeleton(h, { key, repoFullName, branch, isAdmin, orgName, onConnect: msg })`. `onConnect` is the
 * message the Connect GitHub button sends. The section is a headless collapsible: give each one drawn in a view its own `key`.
 */
export const GitHubConnectSkeleton = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly repoFullName: string
		readonly branch: string
		readonly isAdmin: boolean
		/** Names the organization the App installs for; null when it is not known yet. */
		readonly orgName: string | null
		readonly onConnect: NoInfer<Msg>
	},
) =>
	GitHubRepoSection(h, {
		key: input.key,
		name: input.repoFullName,
		branch: input.branch,
		isCurrent: true,
		failingCheckCount: 0,
		children: [
			h.div.attr('data-testid', 'github-connect-skeleton').children(
				PlaceholderRows(h),
				h.div.class('px-0.5 pb-0.5 pt-1.5').children(
					h.div
						.class('flex flex-col gap-2 border border-border bg-background p-3')
						.attr('data-testid', 'github-connect-card')
						.children(
							h.div
								.class('flex items-center gap-2 text-xs font-medium text-foreground')
								.children(
									Icon(h, 'Github', Github, { class: 'size-3.5 shrink-0 text-accent' }),
									h.span.children('Connect GitHub to create and manage pull requests'),
								),
							input.isAdmin
								? [
										Button(h, { size: 'xs', class: 'w-full' })
											.on('click', input.onConnect)
											.children('Connect GitHub'),
										h.p
											.class('text-[10px] leading-snug text-muted-foreground')
											.children(finePrintFor(h, input.orgName)),
									]
								: h.p
										.class('text-[10px] leading-snug text-muted-foreground')
										.children('Only organization admins can connect GitHub.'),
						),
				),
			),
		],
	})
