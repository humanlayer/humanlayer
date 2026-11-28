import { Island } from '../../effect-ui/Island'
import { CommentOriginalText as CommentOriginalTextUi } from './CommentOriginalText.ui'

export interface CommentOriginalTextProps {
	/** Saved selection text, rendered as plain text with its line breaks. */
	text: string
}

/**
 * The saved quote an Outdated comment was left on. The preview is clamped by
 * CSS only, so the full text stays in the DOM; a toggle appears while the
 * quote runs past the preview.
 */
export function CommentOriginalText({ text }: CommentOriginalTextProps) {
	return <Island component={CommentOriginalTextUi} props={{ text }} />
}
