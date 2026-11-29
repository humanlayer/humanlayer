import type { Editor } from '@tiptap/react'

import { Island } from '../../effect-ui/Island'
import { CommentRangeRailOverlayV2 as CommentRangeRailOverlayV2Ui } from './CommentRangeRailOverlayV2.ui'

/** One resolved inline comment range that needs a drawn right-edge rail. */
export interface CommentRangeRailV2 {
	/** Stable key, typically the root comment ID. */
	key: string
	/** Resolved inline range document positions. */
	from: number
	to: number
	/** Brighten while any of the range's threads is selected/hovered. */
	active: boolean
}

export interface CommentRangeRailOverlayV2Props {
	editor: Editor | null
	ranges: CommentRangeRailV2[]
}

/**
 * Right-edge rail for precise inline comment ranges. A whole-block comment
 * already shows a right rail (the `inset -2px` box-shadow on its full-width
 * block node); an inline range only tints its text run, so this overlay draws
 * the matching rail — one contiguous bar spanning the range's full vertical
 * extent (first line top → last line bottom), pinned to the document column's
 * right edge beside the gutter avatar.
 *
 * A single unbroken bar (rather than one per wrapped line) keeps the rail
 * reading as one mark for the comment, with no line-leading gaps. The rail x is
 * the editor content column's right edge (where every block's rail lands), so a
 * short last line still draws flush at the column edge rather than at the end of
 * its text. Measurement mirrors the gutter overlay: pure DOM reads during
 * render, invalidated by a mount-scoped ResizeObserver / transaction listener —
 * the only external-system lifecycle here.
 */
export function CommentRangeRailOverlayV2({ editor, ranges }: CommentRangeRailOverlayV2Props) {
	return <Island component={CommentRangeRailOverlayV2Ui} props={{ editor, ranges }} />
}
