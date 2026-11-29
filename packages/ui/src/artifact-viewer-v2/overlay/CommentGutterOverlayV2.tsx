import type { Editor } from '@tiptap/react'

import { Island } from '../../effect-ui/Island'
import { CommentGutterOverlayV2 as CommentGutterOverlayV2Ui } from './CommentGutterOverlayV2.ui'

export interface CommentGutterParticipantV2 {
	name: string
	avatarUrl: string
}

/** One gutter row: all root threads anchored to the same resolved block. */
export interface CommentGutterItemV2 {
	/** Absolute ProseMirror position of the commented block node. */
	blockPos: number
	/** Root comment IDs on this block, in rail display order. */
	rootCommentIds: string[]
	/** Unique thread participants across the block's threads. */
	participants: CommentGutterParticipantV2[]
	/**
	 * For precise-range items, the union document range of the block's threads.
	 * When present the avatar centers on the range's vertical midpoint (aligned
	 * with its rail); absent for whole-block items, which center on the block.
	 */
	anchorFrom?: number
	anchorTo?: number
}

/** Hover/click payload — the V1-compatible contract (ids + rect). */
export interface CommentGutterItemInfoV2 {
	blockPos: number
	rootCommentIds: string[]
	rect: DOMRect
}

export interface CommentGutterOverlayV2Props {
	editor: Editor | null
	items: CommentGutterItemV2[]
	/** Null clears the hover. */
	onItemHover: (info: CommentGutterItemInfoV2 | null) => void
	onItemClick: (info: CommentGutterItemInfoV2) => void
}

/**
 * Basic whole-block comment gutter for Artifact Viewer V2: participant
 * avatars (+N) pinned beside each commented block, with hover/click callbacks
 * matching the V1 gutter's contract shape. Intentionally small — the
 * hardening slice completes NodeView/layout edge cases without replacing this
 * API.
 *
 * Rendered inside a `position: relative` document layer; block tops are
 * measured against the overlay itself. Measurement happens during render
 * (pure DOM reads) and is invalidated by a mount-scoped ResizeObserver /
 * editor-transaction listener — the only external-system lifecycle here.
 */
export function CommentGutterOverlayV2({ editor, items, onItemHover, onItemClick }: CommentGutterOverlayV2Props) {
	return (
		<Island
			component={CommentGutterOverlayV2Ui}
			props={{ editor, items }}
			onEmit={(event) => {
				switch (event._tag) {
					case 'HoveredItem':
						onItemHover({
							blockPos: event.blockPos,
							rootCommentIds: [...event.rootCommentIds],
							rect: toDomRect(event.rect),
						})
						return
					case 'UnhoveredItem':
						onItemHover(null)
						return
					case 'ClickedItem':
						onItemClick({
							blockPos: event.blockPos,
							rootCommentIds: [...event.rootCommentIds],
							rect: toDomRect(event.rect),
						})
				}
			}}
		/>
	)
}

function toDomRect(rect: { x: number; y: number; width: number; height: number }): DOMRect {
	return new DOMRect(rect.x, rect.y, rect.width, rect.height)
}
