import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'

import { cn } from '../../lib/utils'

/** Height reserved above the selection for the floating bar. */
const TOOLBAR_OFFSET_PX = 44

/**
 * Floating selection toolbar shell for Artifact Viewer V2. Positioned from the
 * selection rectangle and rendering caller-supplied action children.
 * `rect` is the viewport rectangle of the active selection (a `DOMRect` fits).
 */
export const SelectionToolbar = <Msg, C extends View.Children<Msg>>(
	h: Html.H<Msg>,
	input: {
		readonly rect: { readonly top: number; readonly left: number; readonly width: number; readonly right: number }
		readonly children: C
		readonly class?: string | undefined
	},
) => {
	const { rect } = input
	const viewportWidth = typeof window === 'undefined' ? rect.right : window.innerWidth
	const top = Math.max(8, rect.top - TOOLBAR_OFFSET_PX)
	const centerX = rect.left + rect.width / 2
	const left = Math.min(Math.max(centerX, 8), viewportWidth - 8)

	return h.div
		.attrs({ role: 'toolbar', 'aria-label': 'Selection actions' })
		.class(cn('artifact-viewer-v2-selection-toolbar fixed z-50', input.class))
		.style({ top: `${top}px`, left: `${left}px`, transform: 'translateX(-50%)' })
		// The toolbar is a viewer-chrome surface; keep pointer interactions from clearing the underlying selection.
		.on('mousedown', () => undefined, { preventDefault: 'always' })
		.children(
			h.div
				.class('flex items-center gap-0.5 rounded-md border border-border bg-popover p-0.5 shadow-lg')
				.children(input.children),
		)
}
