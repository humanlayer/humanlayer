import type { Editor } from '@tiptap/react'

import { Island } from '../../effect-ui/Island'
import { CommentApproximateMarkerOverlayV2 as CommentApproximateMarkerOverlayV2Ui } from './CommentApproximateMarkerOverlayV2.ui'

/** One best-effort marker: Outdated threads whose saved neighbors place them at a block edge. */
export interface CommentApproximateMarkerV2 {
	key: string
	/** Absolute ProseMirror position of the surviving neighbor block. */
	blockPos: number
	edge: 'after' | 'before'
	rootCommentIds: string[]
}

export interface CommentApproximateMarkerOverlayV2Props {
	editor: Editor | null
	markers: CommentApproximateMarkerV2[]
	onMarkerClick: (rootCommentIds: string[]) => void
}

/** Root IDs on a marker element, space-separated for `~=` attribute lookups. */
export const APPROXIMATE_MARKER_ROOT_IDS_ATTRIBUTE = 'data-approximate-root-ids'

/**
 * Dashed boundary markers for Outdated comments placed from surviving neighbor
 * text. Each marker spans the neighbor block's width at its top or bottom edge
 * and never tints document text, so an approximate location never reads as an
 * exact highlight. Measured the same way as the gutter overlay.
 */
export function CommentApproximateMarkerOverlayV2({
	editor,
	markers,
	onMarkerClick,
}: CommentApproximateMarkerOverlayV2Props) {
	return (
		<Island
			component={CommentApproximateMarkerOverlayV2Ui}
			props={{ editor, markers }}
			onEmit={(event) => onMarkerClick([...event.rootCommentIds])}
		/>
	)
}
