import { Island } from '../../effect-ui/Island'
import type { AnchorV2 } from '../anchor/types'
import { BlockCommentComposer as BlockCommentComposerUi } from './BlockCommentComposer.ui'

export interface BlockCommentSubmission {
	contentText: string
	/** TipTap doc JSON string produced by the V2 serializer. */
	contentJson: string
	/** The exact anchor this composer was opened for, forwarded untouched. */
	anchor: AnchorV2
}

export interface BlockCommentComposerProps {
	/** Scopes the persisted draft — one in-progress comment per artifact. */
	artifactId: string
	/** Whole-block anchor of the target block, captured when the composer opened. */
	anchor: AnchorV2
	/** Viewport rectangle of the target block, for popover positioning. */
	blockRect: DOMRect
	onSubmit: (submission: BlockCommentSubmission) => Promise<boolean>
	/** Soft close (Escape). The artifact-scoped draft and exact target are kept. */
	onCloseComposer: () => void
	/** Fully dismiss the target after an explicit Discard. */
	onDismissTarget: () => void
	/** Submit an instant verdict against the composer's exact controller target. */
	onSubmitVerdict: (kind: 'deletion' | 'approval') => void
	currentUserDisplayName?: string
	currentUserAvatarUrl?: string
}

/**
 * Focused-block comment composer: a floating card positioned against the
 * target block's current rectangle, wrapping the reusable `CommentEditor`
 * core and the artifact-scoped sessionStorage draft convention.
 *
 * It receives the block anchor/rect plus submit/dismiss callbacks — it never
 * imports collections, routes, or auth; the consuming app owns persistence.
 */
export function BlockCommentComposer({
	artifactId,
	anchor,
	blockRect,
	onSubmit,
	onCloseComposer,
	onDismissTarget,
	onSubmitVerdict,
	currentUserDisplayName,
	currentUserAvatarUrl,
}: BlockCommentComposerProps) {
	return (
		<Island
			component={BlockCommentComposerUi}
			props={{ artifactId, anchor, blockRect, onSubmit, currentUserDisplayName, currentUserAvatarUrl }}
			onEmit={(event) => {
				switch (event._tag) {
					case 'RequestedCloseComposer':
						onCloseComposer()
						break
					case 'RequestedDismissTarget':
						onDismissTarget()
						break
					case 'RequestedSubmitVerdict':
						onSubmitVerdict(event.kind)
						break
				}
			}}
			islandKey={`block-comment-composer:${artifactId}`}
		/>
	)
}
