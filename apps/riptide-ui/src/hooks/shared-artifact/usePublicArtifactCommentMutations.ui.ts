import { commentAuthorColumns } from '@humanlayer/db/artifact-comment-author'
import type {
	ArtifactCommentPersistence,
	ArtifactCommentProjectionRow,
	CreateV2CommentInput,
	CreateV2ReplyInput,
} from '@humanlayer/ui/artifact-viewer-v2'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import type { Stream } from 'effect'
import { toast } from 'sonner'

import { readApi } from '@/effect-ui/query.ui'
import type { RiptideApiClient } from '@/orpc/client'

import type { GuestArtifactIdentity } from './useGuestArtifactIdentity.ui'

export interface Options {
	artifactId: string
	shareKey: string
	commentsCollection: { utils: { awaitTxId: (txId: number, timeout: number) => Promise<unknown> } }
	requireGuestIdentity: () => Promise<GuestArtifactIdentity>
	rememberGuestIdentity: (identity: GuestArtifactIdentity) => void
	onConfirmed?: () => Promise<unknown>
}

export type CommentWriteTarget = {
	anchorJson?: CreateV2CommentInput['anchorJson']
	contentJson?: unknown
	rootCommentId?: string
}

export const confirmCommentTransaction = async (
	commentsCollection: Options['commentsCollection'],
	transactionId: string,
): Promise<void> => {
	await commentsCollection.utils.awaitTxId(Number(transactionId), 10_000)
}

export const offerCommentUndo = (input: {
	client: RiptideApiClient
	artifactId: string
	shareKey: string
	confirm: (transactionId: string) => Promise<void>
	response: { commentId: string; transactionId: string; undoToken?: string }
}) => {
	const { client, artifactId, shareKey, confirm, response } = input
	if (!response.undoToken) return
	const { commentId, undoToken } = response
	toast('Comment added', {
		duration: 10_000,
		action: {
			label: 'Undo',
			onClick: () => {
				void client.public.artifacts
					.undoComment({
						artifactId,
						shareKey,
						commentId,
						undoToken,
					})
					.then((undoResponse) => confirm(undoResponse.transactionId))
					.catch(() => toast.error('Could not undo comment. The comment is still visible.'))
			},
		},
	})
}

export const optimisticCommentRow = (
	artifactId: string,
	input: CreateV2CommentInput | CreateV2ReplyInput,
	guest: GuestArtifactIdentity,
): ArtifactCommentProjectionRow => {
	const now = BigInt(Date.now())
	return {
		id: input.id,
		artifact_id: artifactId,
		...commentAuthorColumns({
			kind: 'guest',
			anonymousAuthorId: guest.anonymousAuthorId,
			guestName: guest.guestName,
		}),
		reply_to_comment_id: 'rootCommentId' in input ? input.rootCommentId : null,
		created_at: now,
		updated_at: now,
		content_text: input.contentText,
		content_json: 'contentJson' in input ? (input.contentJson ?? null) : null,
		anchor_json: 'anchorJson' in input ? input.anchorJson : null,
		kind: 'comment',
		is_resolved: false,
		is_deleted: false,
		created_by_agent: false,
	}
}

/** Asks for a guest identity, shows the optimistic row while the comment is written, confirms it and offers the undo. */
export async function writePublicComment(
	deps: {
		client: RiptideApiClient
		options: Pick<
			Options,
			| 'artifactId'
			| 'shareKey'
			| 'commentsCollection'
			| 'requireGuestIdentity'
			| 'rememberGuestIdentity'
			| 'onConfirmed'
		>
		addOptimistic: (input: CreateV2CommentInput | CreateV2ReplyInput, guest: GuestArtifactIdentity) => () => void
	},
	input: CreateV2CommentInput | CreateV2ReplyInput,
	target: CommentWriteTarget,
) {
	const { client, options, addOptimistic } = deps
	const confirm = (transactionId: string) => confirmCommentTransaction(options.commentsCollection, transactionId)
	const guestIdentity = await options.requireGuestIdentity()
	const remove = addOptimistic(input, guestIdentity)
	try {
		const response = await client.public.artifacts.createComment({
			artifactId: options.artifactId,
			shareKey: options.shareKey,
			id: input.id,
			contentText: input.contentText,
			guestIdentity,
			...target,
		})
		await confirm(response.transactionId)
		offerCommentUndo({
			client,
			artifactId: options.artifactId,
			shareKey: options.shareKey,
			confirm,
			response,
		})
		options.rememberGuestIdentity(guestIdentity)
		await options.onConfirmed?.()
		return response
	} finally {
		remove()
	}
}

export interface PublicArtifactCommentMutations {
	/** The hook's `persistence`: hand it to the viewer's review as it was. */
	readonly persistence: ArtifactCommentPersistence
	/** The hook's `optimisticRows` now. */
	readonly optimisticRows: () => readonly ArtifactCommentProjectionRow[]
	readonly subscribe: (changed: () => void) => () => void
}

// `usePublicArtifactCommentMutations(options)` for an owner component, which creates it once, in `init`:
//   mutations: opaque<PublicArtifactCommentMutations>(), from `init: () => ({ mutations: createPublicArtifactCommentMutations(() => options) })`
// (one per instance, as the hook's `useState`s were; re-key the owner when `artifactId` or `shareKey` change). The owner follows the
// rows with `Subscription.make('optimistic-comment-rows', optimisticCommentRowsStream(model.mutations).pipe(Stream.map(toMessage)))`,
// puts `[...commentRows, ...optimisticRows]` into the review, and gives the viewer `mutations.persistence`.
// `readOptions` is read each time a comment is written, so what it returns is the latest `requireGuestIdentity`,
// `rememberGuestIdentity` and `onConfirmed` the owner has (the hook took them from its latest render); the API client is read
// from the bridged one then too.
export const createPublicArtifactCommentMutations = (readOptions: () => Options): PublicArtifactCommentMutations => {
	let optimisticRows: readonly ArtifactCommentProjectionRow[] = []
	const listeners = new Set<() => void>()
	const setOptimisticRows = (next: readonly ArtifactCommentProjectionRow[]) => {
		optimisticRows = next
		for (const listener of listeners) {
			listener()
		}
	}

	const addOptimistic = (input: CreateV2CommentInput | CreateV2ReplyInput, guest: GuestArtifactIdentity) => {
		const row = optimisticCommentRow(readOptions().artifactId, input, guest)
		setOptimisticRows([...optimisticRows, row])
		return () => setOptimisticRows(optimisticRows.filter((candidate) => candidate.id !== row.id))
	}

	const write = (input: CreateV2CommentInput | CreateV2ReplyInput, target: CommentWriteTarget) =>
		writePublicComment({ client: readApi().client, options: readOptions(), addOptimistic }, input, target)

	return {
		persistence: {
			async createComment(input: CreateV2CommentInput) {
				return write(input, { anchorJson: input.anchorJson, contentJson: input.contentJson })
			},
			async createReply(input: CreateV2ReplyInput) {
				return write(input, { rootCommentId: input.rootCommentId })
			},
			// Public commenters cannot delete; they undo through the toast instead.
			deleteComment() {},
			resolveComment() {},
		},
		optimisticRows: () => optimisticRows,
		subscribe: (changed) => {
			listeners.add(changed)
			return () => {
				listeners.delete(changed)
			}
		},
	}
}

// The hook's `optimisticRows`: the rows now, then after each change.
export const optimisticCommentRowsStream = (
	mutations: PublicArtifactCommentMutations,
): Stream.Stream<readonly ArtifactCommentProjectionRow[]> =>
	storeStream({ subscribe: mutations.subscribe, read: mutations.optimisticRows })
