import type { Editor } from '@tiptap/react'
import { Island } from '../effect-ui/Island'
import type { BlockComment } from './CommentGutter'
import { CommentGutterOverlay as CommentGutterOverlayUi } from './CommentGutterOverlay.ui'

export interface GutterItemInfo {
	comments: BlockComment[]
	lineNumber: number
	rect: DOMRect
}

interface CommentGutterOverlayProps {
	editor: Editor | null
	onGutterItemHover?: (info: GutterItemInfo | null) => void
	onGutterItemClick?: (info: GutterItemInfo) => void
}

export function CommentGutterOverlay({ editor, onGutterItemHover, onGutterItemClick }: CommentGutterOverlayProps) {
	return (
		<Island
			component={CommentGutterOverlayUi}
			props={{ editor }}
			onEmit={(event) => {
				switch (event._tag) {
					case 'HoveredItem':
						onGutterItemHover?.({
							comments: event.comments,
							lineNumber: event.lineNumber,
							rect: new DOMRect(event.rect.x, event.rect.y, event.rect.width, event.rect.height),
						})
						return
					case 'UnhoveredItem':
						onGutterItemHover?.(null)
						return
					case 'ClickedItem':
						onGutterItemClick?.({
							comments: event.comments,
							lineNumber: event.lineNumber,
							rect: new DOMRect(event.rect.x, event.rect.y, event.rect.width, event.rect.height),
						})
				}
			}}
		/>
	)
}
