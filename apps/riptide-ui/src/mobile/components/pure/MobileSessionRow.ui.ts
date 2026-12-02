import type { Html } from '@effect/ui/html'
import { type SessionLabel } from '@humanlayer/ui/components/session-label-badge.ui'
import { SessionLabelBadge } from '@humanlayer/ui/components/session-label-badge.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { Archive, ChevronRight, MessageCircleQuestion, TriangleAlert } from 'lucide'

import type { SessionStatus } from '@/components/session-table/types'

const renderStatusIndicator = <Msg>(h: Html.H<Msg>, status?: SessionStatus) => {
	switch (status) {
		case 'running':
			return SyncGridAnimation(h, {
				variant: 'ring',
				synchronized: true,
				size: 'sm',
				class: 'text-[var(--terminal-success)]',
			})
		case 'interrupt_requested':
			return SyncGridAnimation(h, {
				variant: 'ring',
				synchronized: true,
				size: 'sm',
				class: 'text-[var(--terminal-warning)]',
			})
		case 'needs_approval':
			return Icon(h, 'MessageCircleQuestion', MessageCircleQuestion, {
				class: 'w-4 h-4 text-[var(--terminal-warning)]',
				strokeWidth: 2,
			})
		case 'failed':
			return Icon(h, 'TriangleAlert', TriangleAlert, {
				class: 'w-4 h-4 text-[var(--terminal-error)]',
				strokeWidth: 2,
			})
		case 'lost':
			return Icon(h, 'TriangleAlert', TriangleAlert, {
				class: 'w-4 h-4 text-[var(--terminal-warning)]',
				strokeWidth: 2,
			})
		case 'launching':
		case 'ready_for_launch':
		case 'resuming':
			return SyncGridAnimation(h, {
				variant: 'snake',
				synchronized: true,
				size: 'sm',
				speed: 120,
				class: 'text-muted-foreground',
			})
		default:
			return undefined
	}
}

// Two-row layout: title (left) + status indicator (right), then label and archived marker (left) + time (right).
// Chain the click on the result: `MobileSessionRow(h, { title, status, label, createdAt }).on('click', ClickedSession())`.
export const MobileSessionRow = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly title: string
		readonly status?: SessionStatus | undefined
		readonly label?: SessionLabel | undefined
		readonly createdAt?: string | undefined
		readonly archived?: boolean | undefined
	},
) => {
	const { title, status, label, createdAt, archived = false } = input
	const statusIndicator = renderStatusIndicator(h, status)
	return h.button
		.attrs({ type: 'button' })
		.class(
			cn(
				'w-full flex items-stretch gap-2 px-4 py-3 min-h-[48px]',
				'text-left border-b border-border last:border-b-0',
				'bg-background hover:bg-accent/5 active:bg-accent/10',
				'transition-colors cursor-pointer',
				archived && 'opacity-60',
			),
		)
		.children(
			h.div
				.class('flex-1 min-w-0 flex flex-col justify-center gap-1')
				.children(
					h.div
						.class('flex items-center gap-2')
						.children(
							h.span.class('flex-1 min-w-0 text-sm font-medium truncate').children(title),
							statusIndicator
								? h.div
										.class('shrink-0 w-4 h-4 flex items-center justify-center')
										.children(statusIndicator)
								: undefined,
						),
					h.div
						.class('flex items-center justify-between')
						.children(
							h.div
								.class('flex items-center gap-2')
								.children(
									label ? SessionLabelBadge(h, { label }) : undefined,
									archived
										? h.span
												.class('inline-flex items-center gap-1 text-xs text-muted-foreground')
												.children(Icon(h, 'Archive', Archive, { class: 'h-3 w-3' }), 'Archived')
										: undefined,
								),
							createdAt
								? h.span.class('text-xs text-muted-foreground shrink-0').children(createdAt)
								: undefined,
						),
				),
			h.div
				.class('shrink-0 flex items-center')
				.children(Icon(h, 'ChevronRight', ChevronRight, { class: 'h-5 w-5 text-muted-foreground' })),
		)
}
