import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { MessageSquareText } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { cn } from '../../lib/utils'
import type { CountedOutlineItem } from './comment-counts'

export interface ArtifactOutlineInput<Msg> {
	/** Nested H1–H3 outline entries in document order. */
	readonly items: ReadonlyArray<CountedOutlineItem>
	/** ID of the clicked/active entry; null when nothing is active. */
	readonly activeItemId: string | null
	/** Fired when an entry row is activated. Navigation is owned by the caller. */
	readonly onItemClick: (item: CountedOutlineItem) => Msg
	readonly class?: string | undefined
}

const commentCountLabel = (count: number) => `${count} open review ${count === 1 ? 'comment' : 'comments'}`

const OutlineList = <Msg>(
	h: Html.H<Msg>,
	input: Pick<ArtifactOutlineInput<Msg>, 'items' | 'activeItemId' | 'onItemClick'>,
): View.Content<Msg> =>
	h.ul.class('artifact-viewer-v2-outline-list').children(
		input.items.map((item) =>
			h.li.key(item.id).children(
				h.button
					.attrs({ type: 'button' })
					.class('artifact-viewer-v2-outline-row')
					.attr('aria-current', item.id === input.activeItemId ? 'location' : undefined)
					.attr('title', item.text)
					.on('click', () => input.onItemClick(item))
					.children(
						h.span.class('artifact-viewer-v2-outline-row-text').children(item.text),
						item.commentCount > 0 &&
							h.span
								.class('artifact-viewer-v2-outline-comment-count')
								.attr('aria-label', commentCountLabel(item.commentCount))
								.children(
									Icon(h, 'MessageSquareText', MessageSquareText),
									h.span.attr('aria-hidden', 'true').children(String(item.commentCount)),
								),
					),
				item.children.length > 0 &&
					OutlineList(h, { items: item.children, activeItemId: input.activeItemId, onItemClick: input.onItemClick }),
			),
		),
	)

/**
 * Navigable document outline. Renders nested heading rows from input with
 * active styling; the consuming composition owns heading extraction, active
 * state, and click-to-scroll behavior.
 */
export const ArtifactOutline = <Msg>(h: Html.H<Msg>, input: ArtifactOutlineInput<Msg>) =>
	h.nav
		.attr('aria-label', 'Document outline')
		.class(cn('artifact-viewer-v2-outline', input.class))
		.children(
			input.items.length === 0
				? h.p.class('artifact-viewer-v2-outline-empty').children('No headings')
				: OutlineList(h, input),
		)
