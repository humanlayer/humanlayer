import type { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { X } from 'lucide'

export interface LauncherRecentDraft {
	id: string
	text: string
	timeLabel: string
}

export interface LauncherRecentDraftsProps {
	drafts: readonly LauncherRecentDraft[]
	visible: boolean
	disabled?: boolean
	onRestore: (draftId: string) => void
	onArchive: (draftId: string) => void
	onViewAll: () => void
}

/**
 * Provider-free recent task draft list. `headingId` replaces `useId`: one list is drawn at a time, so the default is
 * unique on the page; pass another when two are drawn.
 */
export const LauncherRecentDrafts = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly drafts: LauncherRecentDraftsProps['drafts']
		readonly visible: boolean
		readonly disabled?: boolean | undefined
		readonly headingId?: string | undefined
		readonly onRestore: (draftId: string) => Msg
		readonly onArchive: (draftId: string) => Msg
		readonly onViewAll: () => Msg
	},
) => {
	if (!input.visible || input.drafts.length === 0) {
		return undefined
	}
	const disabled = input.disabled ?? false
	const headingId = input.headingId ?? 'launcher-recent-drafts-heading'

	return h.section
		.attrs({ 'aria-labelledby': headingId, 'data-launcher-recent-drafts': 'true' })
		.class('mt-6')
		.children(
			h.h2
				.attr('id', headingId)
				.class('mb-1 px-1 font-mono text-[10px] font-medium uppercase tracking-wider text-muted-foreground')
				.children('Recent drafts'),
			h.ul
				.attr('aria-label', 'Recent task drafts')
				.class('flex flex-col')
				.children(
					input.drafts.map((draft) =>
						h.li
							.key(draft.id)
							.class('group flex items-center gap-2 border-b border-border/40 px-1 py-1.5 text-sm')
							.children(
								h.button
									.attr('type', 'button')
									.attr('aria-label', `Restore draft ${draft.text}`)
									.class(
										'flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left hover:text-[var(--terminal-accent)]',
									)
									.disabled(disabled)
									.on('click', () => input.onRestore(draft.id))
									.children(
										h.span.class('min-w-0 flex-1 truncate').children(draft.text),
										draft.timeLabel
											? h.span
													.class('shrink-0 text-xs text-muted-foreground')
													.children(draft.timeLabel)
											: undefined,
									),
								h.button
									.attr('type', 'button')
									.attr('aria-label', `Archive draft ${draft.text}`)
									.class(
										'shrink-0 cursor-pointer p-1 text-muted-foreground opacity-60 transition-opacity hover:text-foreground group-hover:opacity-100',
									)
									.disabled(disabled)
									.on('click', () => input.onArchive(draft.id))
									.children(Icon(h, 'X', X, { class: 'size-3.5' })),
							),
					),
				),
			h.div.class('mt-2 px-1').children(
				h.button
					.attr('type', 'button')
					.class('cursor-pointer text-xs text-muted-foreground transition-colors hover:text-foreground')
					.disabled(disabled)
					.on('click', () => input.onViewAll())
					.children('View all drafts'),
			),
		)
}
