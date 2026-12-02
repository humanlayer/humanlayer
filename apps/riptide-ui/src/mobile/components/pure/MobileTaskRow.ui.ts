import type { Html } from '@effect/ui/html'
import { type SessionLabel } from '@humanlayer/ui/components/session-label-badge.ui'
import { SessionLabelBadge } from '@humanlayer/ui/components/session-label-badge.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { ArrowRight, ChevronRight, List, MessageCircleQuestion, TriangleAlert } from 'lucide'

export type TaskStatus =
	| 'needs_approval'
	| 'failed'
	| 'lost'
	| 'running'
	| 'pending'
	| 'interrupt_requested'
	| 'has_next_step'
	| 'idle'

const renderTaskStatusIndicator = <Msg>(h: Html.H<Msg>, status: TaskStatus) => {
	switch (status) {
		case 'needs_approval':
			return Icon(h, 'MessageCircleQuestion', MessageCircleQuestion, {
				class: 'w-4 h-4 text-[var(--terminal-warning)] animate-pulse-warning',
				strokeWidth: 2,
			})
		case 'failed':
			return Icon(h, 'TriangleAlert', TriangleAlert, {
				class: 'w-4 h-4 text-[var(--terminal-error)] animate-pulse-error',
				strokeWidth: 2,
			})
		case 'lost':
			return Icon(h, 'TriangleAlert', TriangleAlert, {
				class: 'w-4 h-4 text-[var(--terminal-warning)]',
				strokeWidth: 2,
			})
		case 'running':
			return SyncGridAnimation(h, {
				variant: 'ring',
				synchronized: true,
				size: 'sm',
				class: 'text-[var(--terminal-success)]',
			})
		case 'pending':
			return SyncGridAnimation(h, {
				variant: 'snake',
				synchronized: true,
				size: 'sm',
				speed: 120,
				class: 'text-muted-foreground',
			})
		case 'interrupt_requested':
			return SyncGridAnimation(h, {
				variant: 'ring',
				synchronized: true,
				size: 'sm',
				class: 'text-[var(--terminal-warning)]',
			})
		case 'has_next_step':
			return Icon(h, 'ArrowRight', ArrowRight, {
				class: 'w-4 h-4 text-[var(--terminal-success)] animate-pulse-success',
				strokeWidth: 2,
			})
		default:
			return undefined
	}
}

// Touch-friendly task row for the mobile tasks list: title (left) and optional status indicator (right), then label
// (left) and session count (right), with a full-height chevron on the right.
// Chain the click on the result: `MobileTaskRow(h, { taskName, label, sessionCount, status }).on('click', ClickedTask())`.
export const MobileTaskRow = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly taskName: string
		readonly label?: SessionLabel | undefined
		readonly sessionCount: number
		readonly status: TaskStatus
	},
) => {
	const { taskName, label, sessionCount, status } = input
	const hasBottomRow = label || sessionCount > 0
	const statusIndicator = renderTaskStatusIndicator(h, status)

	return h.button
		.attrs({ type: 'button' })
		.class(
			cn(
				'w-full flex items-stretch gap-2 px-4 py-3 min-h-[48px]',
				'text-left border-b border-border last:border-b-0',
				'bg-background hover:bg-accent/5 active:bg-accent/10',
				'transition-colors cursor-pointer',
			),
		)
		.children(
			h.div
				.class('flex-1 min-w-0 flex flex-col justify-center gap-1')
				.children(
					h.div
						.class('flex items-center gap-2')
						.children(
							h.span.class('flex-1 min-w-0 text-sm font-medium truncate').children(taskName),
							statusIndicator
								? h.div
										.class('shrink-0 w-4 h-4 flex items-center justify-center')
										.children(statusIndicator)
								: undefined,
						),
					hasBottomRow
						? h.div
								.class('flex items-center justify-between')
								.children(
									h.div.children(label ? SessionLabelBadge(h, { label }) : undefined),
									h.span
										.class('flex items-center gap-1 text-muted-foreground')
										.children(
											Icon(h, 'List', List, { class: 'h-3 w-3' }),
											h.span.class('text-xs tabular-nums').children(String(sessionCount)),
										),
								)
						: undefined,
				),
			h.div
				.class('shrink-0 flex items-center')
				.children(Icon(h, 'ChevronRight', ChevronRight, { class: 'h-5 w-5 text-muted-foreground' })),
		)
}
