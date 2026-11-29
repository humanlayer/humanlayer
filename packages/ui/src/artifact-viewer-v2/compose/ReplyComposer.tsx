import { Island } from '../../effect-ui/Island'
import { ReplyComposer as ReplyComposerUi } from './ReplyComposer.ui'

export interface ReplyComposerProps {
	/** The root comment this reply belongs to; scopes the persisted draft. */
	rootCommentId: string
	/**
	 * Persist the reply body. Resolves `true` once the reply is confirmed so the
	 * per-thread draft can be cleared; `false` keeps the draft for retry.
	 */
	onSubmit: (contentText: string) => Promise<boolean>
	/** Soft close (Escape / outside interaction). The per-thread draft is kept. */
	onDismiss: () => void
	currentUserDisplayName?: string
	currentUserAvatarUrl?: string
}

/**
 * Root-comment-scoped reply composer: the reusable `CommentEditor` core wrapped
 * with the `comment:reply:{rootCommentId}` sessionStorage draft convention.
 * Rendered inline beneath a thread card in the review rail; it never imports
 * collections, routes, or auth — the consuming app owns persistence.
 */
export function ReplyComposer({
	rootCommentId,
	onSubmit,
	onDismiss,
	currentUserDisplayName,
	currentUserAvatarUrl,
}: ReplyComposerProps) {
	return (
		<Island
			component={ReplyComposerUi}
			props={{ rootCommentId, onSubmit, currentUserDisplayName, currentUserAvatarUrl }}
			onEmit={() => onDismiss()}
			islandKey={`reply-composer:${rootCommentId}`}
		/>
	)
}
